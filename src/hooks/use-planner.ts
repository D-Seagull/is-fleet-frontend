import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useUnreadSummary } from "@/hooks/use-unread";
import { useDmUnreadSummary } from "@/hooks/use-dm-unread";
import type { PlannerPick } from "@/lib/planner-scope";
import { columnForStatus, loadedAfter, type Board, type BoardColumn, type BoardScope, type BoardTruck } from "@/lib/planner";
import type { TripStatus } from "@/hooks/use-trips";
import type { DayPlan, ParkingOption, SavedParking } from "@/lib/day-plan";
import type { CalendarData } from "@/lib/planner-calendar";
import type { ShiftedTrip } from "@/lib/shift-trip";

/**
 * Under the "trucks" key on purpose: the app-wide syncs already invalidate
 * ["trucks"] on every trip change (`tripUpdated`) and truck move
 * (`truckChanged`), so the board follows statuses live with no extra wiring.
 */
export const plannerBoardKey = (scope: BoardScope) => ["trucks", "planner", scope] as const;

export function usePlannerBoard(scope: BoardScope) {
  const query = useQuery<Board>({
    queryKey: plannerBoardKey(scope),
    queryFn: async () => {
      const res = await api.get("/planner/board", { params: { scope } });
      return res.data;
    },
    // Late flags depend on the clock: refresh now and then even when quiet.
    refetchInterval: 60_000,
  });

  // New chat messages move the unread summaries (kept live by their own
  // socket syncs); follow them so a card's last message changes too. One
  // refetch per burst of messages.
  const queryClient = useQueryClient();
  const { dataUpdatedAt: unreadAt } = useUnreadSummary();
  const { dataUpdatedAt: dmAt } = useDmUnreadSummary();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: ["trucks", "planner"] });
    }, 1500);
    return () => clearTimeout(timer);
  }, [unreadAt, dmAt, queryClient]);

  return query;
}

/**
 * The calendar plan: trips and day plans of `days` days from `from`. Under
 * ["trucks", "planner"] too, so trip changes and sent plans refresh it.
 */
/** `days` null = up to the end of the week of the queue's last day (server decides). */
export function usePlannerCalendar(
  { scope, managerId }: PlannerPick,
  from: string,
  days: number | null,
  enabled = true,
) {
  return useQuery<CalendarData>({
    queryKey: ["trucks", "planner", "calendar", scope, managerId, from, days],
    queryFn: async () => {
      const res = await api.get("/planner/calendar", {
        params: { scope, from, ...(managerId && { managerId }), ...(days && { days }) },
      });
      return res.data;
    },
    enabled,
    placeholderData: (prev) => prev,
  });
}

/**
 * A card dropped on another column: the current trip's status, set by the
 * manager (PATCH /trips/:id/status). The card moves at once and comes back
 * if the server says no; the board refetches after either way.
 */
export function useBoardStatusMove(scope: BoardScope) {
  const queryClient = useQueryClient();
  const key = plannerBoardKey(scope);
  return useMutation({
    mutationFn: async ({ tripId, status }: { truckId: string; tripId: string; status: TripStatus }) => {
      const res = await api.patch(`/trips/${tripId}/status`, { status });
      return res.data;
    },
    onMutate: async ({ truckId, status }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<Board>(key);
      queryClient.setQueryData<Board>(key, (old) =>
        old && {
          ...old,
          trucks: old.trucks.map((t) =>
            t.id === truckId && t.trip
              ? (() => {
                  const loaded = loadedAfter(status, t.trip.loaded);
                  return { ...t, column: columnForStatus(status, loaded), trip: { ...t.trip, status, loaded } };
                })()
              : t,
          ),
        },
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(key, ctx.prev);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["trucks"] });
      void queryClient.invalidateQueries({ queryKey: ["trips"] });
      void queryClient.invalidateQueries({ queryKey: ["trips-by-truck"] });
    },
  });
}

/** The plan of one truck for one day (null = none yet). */
export function useDayPlan(truckId: string, date: string) {
  return useQuery<DayPlan | null>({
    queryKey: ["day-plan", truckId, date],
    queryFn: async () => {
      const res = await api.get("/planner/day-plan", { params: { truckId, date } });
      return (res.data || null) as DayPlan | null;
    },
    enabled: !!truckId && !!date,
  });
}

export interface SaveDayPlanPayload {
  truckId: string;
  date: string;
  parkingName: string | null;
  parkingAddress: string | null;
  parkingCoords: string | null;
  parkingGuarded: boolean;
  moreParkings: ParkingOption[];
  pauseHours: number | null;
  arrivalTime: string | null;
  arrivalStopId: string | null;
  ref: string | null;
  info: string | null;
  alarmAt: string | null;
}

export function useSaveDayPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: SaveDayPlanPayload) => {
      const res = await api.put("/planner/day-plan", payload);
      return res.data as DayPlan;
    },
    onSuccess: (plan) => {
      queryClient.setQueryData(["day-plan", plan.truckId, plan.date], plan);
      // The calendar shows which days have a plan.
      void queryClient.invalidateQueries({ queryKey: ["trucks", "planner", "calendar"] });
    },
  });
}

/** Throw away a day's unsent plan. */
export function useDeleteDayPlanDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (p: { truckId: string; date: string }) =>
      api.delete("/planner/day-plan", { params: { truckId: p.truckId, date: p.date } }),
    onSuccess: (_res, p) => {
      queryClient.setQueryData(["day-plan", p.truckId, p.date], null);
      // Gone from the calendar at once, not after the refetch.
      queryClient.setQueriesData<CalendarData>({ queryKey: ["trucks", "planner", "calendar"] }, (old) =>
        old && { ...old, plans: old.plans.filter((x) => x.truckId !== p.truckId || x.date !== p.date) },
      );
    },
    // Also when refused: it may have been sent meanwhile.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["trucks", "planner", "calendar"] }),
  });
}

/** Move a trip's dates by whole days; the caller tells the driver. */
export function useShiftTripDates() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (p: { tripId: string; days: number }) =>
      (await api.patch(`/trips/${p.tripId}/shift-dates`, { days: p.days })).data as ShiftedTrip,
    onSuccess: (res) => {
      // On its new dates at once, not after the refetch.
      const moved = new Map(res.stops.map((s) => [s.id, s]));
      queryClient.setQueriesData<CalendarData>({ queryKey: ["trucks", "planner", "calendar"] }, (old) =>
        old && {
          ...old,
          trips: old.trips.map((x) =>
            x.id === res.id ? { ...x, stops: x.stops.map((s) => ({ ...s, ...moved.get(s.id) })) } : x,
          ),
        },
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["trucks", "planner"] });
      void queryClient.invalidateQueries({ queryKey: ["trips-by-truck"] });
      void queryClient.invalidateQueries({ queryKey: ["trips"] });
    },
  });
}

export function useMarkDayPlanSent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...alarm
    }: {
      id: string;
      /** "YYYY-MM-DDTHH:mm" on the driver's clock; null = no alarm. */
      alarmTime: string | null;
      alarmTitle: string;
      alarmNote?: string;
    }) => {
      const res = await api.patch(`/planner/day-plan/${id}/sent`, alarm);
      return res.data as DayPlan;
    },
    onSuccess: (plan) => {
      queryClient.setQueryData(["day-plan", plan.truckId, plan.date], plan);
      void queryClient.invalidateQueries({ queryKey: ["trucks", "planner"] });
      void queryClient.invalidateQueries({ queryKey: ["alarms"] });
    },
  });
}

export function useSavedParkings() {
  return useQuery<SavedParking[]>({
    queryKey: ["saved-parkings"],
    queryFn: async () => (await api.get("/planner/parkings")).data,
    staleTime: 5 * 60_000,
  });
}

const memoKey = (truckId: string, date: string) => ["truck-memo", truckId, date] as const;

/** My private note about a truck for a day ("" = none). */
export function useTruckMemo(truckId: string, date: string) {
  return useQuery<string>({
    queryKey: memoKey(truckId, date),
    queryFn: async () => (await api.get("/planner/truck-memo", { params: { truckId, date } })).data.content,
  });
}

/**
 * Write that note; empty text removes it. Saves run one after another, so an
 * earlier text never lands over a later one.
 */
export function useSaveTruckMemo(truckId: string, date: string) {
  const queryClient = useQueryClient();
  return useMutation({
    scope: { id: `truck-memo:${truckId}:${date}` },
    mutationFn: (content: string) => api.put("/planner/truck-memo", { truckId, date, content }),
    // At once: coming back to the day mid-save must not show the old text.
    onMutate: async (content) => {
      await queryClient.cancelQueries({ queryKey: memoKey(truckId, date) });
      queryClient.setQueryData(memoKey(truckId, date), content.trim() ? content : "");
      queryClient.setQueriesData<CalendarData>({ queryKey: ["trucks", "planner", "calendar"] }, (old) =>
        old && {
          ...old,
          memos: [
            ...(old.memos ?? []).filter((m) => m.truckId !== truckId || m.date !== date),
            ...(content.trim() ? [{ truckId, date, content }] : []),
          ],
        },
      );
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: memoKey(truckId, date) }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["trucks", "planner", "calendar"] }),
  });
}

export function useSaveParking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (p: { name: string; address: string | null; coords: string | null; guarded: boolean }) =>
      (await api.post("/planner/parkings", p)).data as SavedParking,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["saved-parkings"] }),
  });
}

export function useDeleteParking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/planner/parkings/${id}`)).data,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["saved-parkings"] }),
  });
}

/**
 * Put a truck in / take it out of the "Запланована" column by hand. The card
 * moves at once and comes back if the server says no.
 */
export function useSetScheduled(scope: BoardScope) {
  const queryClient = useQueryClient();
  const key = plannerBoardKey(scope);
  return useMutation({
    mutationFn: async (p: { truckId: string; date: string; scheduled: boolean }) =>
      (await api.put("/planner/scheduled", p)).data,
    onMutate: async ({ truckId, scheduled }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<Board>(key);
      queryClient.setQueryData<Board>(key, (old) =>
        old && { ...old, trucks: old.trucks.map((t) => (t.id === truckId ? { ...t, scheduled } : t)) },
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(key, ctx.prev);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["trucks", "planner"] }),
  });
}

/**
 * A change of the board that shows at once and comes back if the server says
 * no; everything under ["trucks"] refetches after either way.
 */
function useBoardPatch<V>(
  scope: BoardScope,
  request: (vars: V) => Promise<unknown>,
  patch: (truck: BoardTruck, vars: V) => BoardTruck,
) {
  const queryClient = useQueryClient();
  const key = plannerBoardKey(scope);
  return useMutation({
    mutationFn: request,
    onMutate: async (vars: V) => {
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<Board>(key);
      queryClient.setQueryData<Board>(key, (old) => old && { ...old, trucks: old.trucks.map((t) => patch(t, vars)) });
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(key, ctx.prev);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["trucks"] });
      void queryClient.invalidateQueries({ queryKey: ["trucks-my"] });
    },
  });
}

/** My own order of a column's cards, top first; an empty list = automatic again. */
export function useSetCardOrder(scope: BoardScope) {
  return useBoardPatch(
    scope,
    (p: { column: BoardColumn; truckIds: string[] }) => api.put("/planner/card-order", p),
    (truck, { column, truckIds }) => {
      const position = truckIds.indexOf(truck.id);
      if (position >= 0) return { ...truck, pin: { column, position } };
      return truckIds.length === 0 && truck.pin?.column === column ? { ...truck, pin: null } : truck;
    },
  );
}

/** Mark a truck under repair / back in work (Truck.status, trips untouched). */
export function useSetRepair(scope: BoardScope) {
  return useBoardPatch(
    scope,
    (p: { truckId: string; repair: boolean }) =>
      api.patch(`/trucks/${p.truckId}`, { status: p.repair ? "REPAIR" : "AVAILABLE" }),
    (truck, { truckId, repair }) => (truck.id === truckId ? { ...truck, repair } : truck),
  );
}

export interface TripHistory {
  createdAt: string;
  events: {
    from: TripStatus | null;
    to: TripStatus;
    /** With ON_SITE: at the unloading place. */
    atUnloading?: boolean;
    at: string;
    actorName: string | null;
    actorRole: string | null;
  }[];
}

/** A trip's status history (the panel's status strip). Refreshes with the board. */
export function useTripHistory(tripId: string | null | undefined) {
  return useQuery<TripHistory>({
    queryKey: ["trucks", "planner", "history", tripId],
    queryFn: async () => (await api.get(`/planner/trips/${tripId}/history`)).data,
    enabled: !!tripId,
  });
}
