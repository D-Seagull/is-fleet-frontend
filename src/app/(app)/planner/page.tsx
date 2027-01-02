"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, CalendarDays, Columns3, ListRestart, Map as MapIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  useBoardStatusMove,
  useDeleteDayPlanDraft,
  usePlannerBoard,
  useSetCardOrder,
  useSetRepair,
  useSetScheduled,
  useShiftTripDates,
} from "@/hooks/use-planner";
import { useUpdateTruck } from "@/hooks/use-trucks";
import { useAssignableManagers } from "@/hooks/use-managers";
import { fullName } from "@/lib/format";
import { useConfirm } from "@/components/confirm-dialog";
import { NewTripDialog } from "@/components/truck-detail-panel/new-trip-dialog";
import { PlannerPanel, type PlannerTab } from "@/components/planner/planner-panel";
import { useAuthStore } from "@/store/auth";
import { useBoardDrag } from "@/hooks/use-board-drag";
import type { StopType, TripStatus } from "@/hooks/use-trips";
import { useUnreadSummary } from "@/hooks/use-unread";
import { useDmUnreadSummary } from "@/hooks/use-dm-unread";
import { useSidebar } from "@/components/ui/sidebar";
import { PageSearch } from "@/components/page-search";
import { TruckCard } from "@/components/planner/truck-card";
import { ManagerPicker } from "@/components/planner/manager-picker";
import { teamOf, trucksInPick, type PlannerPick } from "@/lib/planner-scope";
import { ManagerStrip } from "@/components/planner/manager-strip";
import { CalendarView } from "@/components/planner/calendar-view";
import { MapView, preloadMap } from "@/components/planner/map-view";
import type { ParkingDraft } from "@/lib/day-plan";
import { enqueueMessage } from "@/lib/message-outbox";
import { composeShiftMessage } from "@/lib/shift-trip";
import { stopLabel } from "@/lib/stop-types";
import type { CalendarTrip } from "@/lib/planner-calendar";
import { ReassignTruckDialog } from "@/components/truck-detail-panel/reassign-truck-dialog";
import { TruckDetailPanel } from "@/components/truck-detail-panel";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  BOARD_COLUMNS,
  boardMove,
  displayColumn,
  groupBoard,
  hasOwnOrder,
  matchesBoardTruck,
  placeCard,
  type BoardColumn,
  type BoardScope,
  type BoardTruck,
} from "@/lib/planner";

const COLUMN_DOT: Record<BoardColumn, string> = {
  FREE: "bg-slate-500",
  LOADING: "bg-orange-500",
  UNLOADING: "bg-purple-500",
  SCHEDULED: "bg-emerald-500",
  REPAIR: "bg-red-500",
};

/** A light tint of the column's colour behind its lane. */
const COLUMN_BG: Record<BoardColumn, string> = {
  FREE: "bg-slate-500/[0.07]",
  LOADING: "bg-orange-500/[0.07]",
  UNLOADING: "bg-purple-500/[0.07]",
  SCHEDULED: "bg-emerald-500/[0.08]",
  REPAIR: "bg-red-500/[0.07]",
};

/**
 * Where a dragged card can land: a column; another truck (its trip moves
 * there); above / below a card of its own column (my order); a manager
 * (teamlead hands the truck over).
 */
type DropTarget = BoardColumn | `${"truck" | "before" | "after" | "manager"}:${string}`;

/** In its own column the middle of a card takes the trip, the edges set the order. */
const REASSIGN_ZONE = [0.3, 0.7] as const;

/** What the element under the pointer means for the dragged card. */
function dropTargetAt(truck: BoardTruck, trucks: BoardTruck[], under: Element, y: number): DropTarget | null {
  if (under.closest("[data-board-strip]")) {
    const id = under.closest<HTMLElement>("[data-board-manager]")?.dataset.boardManager;
    return id ? `manager:${id}` : null;
  }
  const colEl = under.closest<HTMLElement>("[data-board-column]");
  if (!colEl) return null;
  const col = colEl.dataset.boardColumn as BoardColumn;
  const own = displayColumn(truck) === col;

  const cardEl = under.closest<HTMLElement>("[data-board-truck]");
  const to = cardEl && trucks.find((x) => x.id === cardEl.dataset.boardTruck);
  if (cardEl && to && to.id !== truck.id) {
    // The server needs a driver on the new truck; one standing in repair is no target.
    const takesTrip = !!truck.trip && !!to.driver && !(to.repair && !to.trip);
    if (!own) return takesTrip ? `truck:${to.id}` : boardMove(truck, col) ? col : null;
    const rect = cardEl.getBoundingClientRect();
    const part = (y - rect.top) / rect.height;
    if (takesTrip && part > REASSIGN_ZONE[0] && part < REASSIGN_ZONE[1]) return `truck:${to.id}`;
    return `${part < 0.5 ? "before" : "after"}:${to.id}`;
  }
  if (!own) return boardMove(truck, col) ? col : null;
  if (cardEl) return null; // over itself: stays
  // Between cards or below the last one: the nearest place.
  const cards = [...colEl.querySelectorAll<HTMLElement>("[data-board-truck]")].filter(
    (el) => el.dataset.boardTruck !== truck.id,
  );
  const below = cards.find((el) => {
    const r = el.getBoundingClientRect();
    return y < r.top + r.height / 2;
  });
  if (below) return `before:${below.dataset.boardTruck}`;
  const last = cards.at(-1);
  return last ? `after:${last.dataset.boardTruck}` : null;
}

/** Board, calendar or map, remembered on this device. */
const VIEW_KEY = "planner.view";
const VIEWS = { board: Columns3, calendar: CalendarDays, map: MapIcon };
type PlannerView = keyof typeof VIEWS;
const readView = (): PlannerView => {
  const v = localStorage.getItem(VIEW_KEY);
  return v === "calendar" || v === "map" ? v : "board";
};
const subscribeView = (cb: () => void) => {
  window.addEventListener(VIEW_KEY, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(VIEW_KEY, cb);
    window.removeEventListener("storage", cb);
  };
};
const pickView = (v: PlannerView) => {
  localStorage.setItem(VIEW_KEY, v);
  window.dispatchEvent(new Event(VIEW_KEY));
};

export default function PlannerPage() {
  const t = useTranslations("planner");
  const router = useRouter();
  const { isMobile } = useSidebar();
  const me = useAuthStore((s) => s.user);
  // A teamlead / admin gets the whole company once and narrows it here: the
  // picker's counts need it anyway, and switching is instant.
  const isLead = me?.role === "ADMIN" || me?.role === "TEAMLEAD";
  const [picked, setPicked] = useState<PlannerPick | null>(null);
  // Board, calendar or map, remembered on this device.
  const view = useSyncExternalStore(subscribeView, readView, () => "board" as const);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const boardScope: BoardScope = isLead ? "all" : picked?.scope === "all" ? "all" : "my";
  const { data: board, isLoading: boardLoading } = usePlannerBoard(boardScope);
  const { data: managers, isLoading: managersLoading } = useAssignableManagers(isLead);
  const team = useMemo(() => teamOf(managers ?? [], me?.id), [managers, me?.id]);
  const hasOwn = !isLead || !!board?.trucks.some((x) => x.manager?.id === me?.id);
  // Own trucks first; a lead without any starts from everyone's.
  const pick: PlannerPick =
    picked && (picked.scope !== "my" || hasOwn) ? picked : { scope: hasOwn ? "my" : "all", managerId: null };
  const { scope, managerId } = pick;
  const isLoading = boardLoading || (scope === "team" && managersLoading);
  const scopes = (["my", "team", "all"] as const).filter((s) =>
    s === "my" ? hasOwn : s === "team" ? me?.role === "TEAMLEAD" : true,
  );
  const setScope = (s: PlannerPick["scope"]) => setPicked({ scope: s, managerId: null });
  const scopeTrucks = useMemo(
    () => (isLead ? trucksInPick(board?.trucks ?? [], { scope, managerId: null }, me?.id, team) : (board?.trucks ?? [])),
    [isLead, board, scope, me?.id, team],
  );
  const trucks = useMemo(
    () => (managerId ? scopeTrucks.filter((x) => x.manager?.id === managerId) : scopeTrucks),
    [scopeTrucks, managerId],
  );
  // A teamlead picks from the team, an admin from the whole company.
  const pickFrom = !isLead ? null : scope === "team" ? team : scope === "all" && me?.role === "ADMIN" ? managers : null;
  /** Several managers at once: name them on the cards, group the calendar. */
  const mixed = isLead && scope !== "my" && !managerId;
  const { data: unreadSummary } = useUnreadSummary();
  const { data: dmUnread } = useDmUnreadSummary();
  const tStatus = useTranslations("common.tripStatus");
  const tStop = useTranslations("common.stopType");
  const tActions = useTranslations("common.actions");
  const shiftTripDates = useShiftTripDates();
  const deleteDraft = useDeleteDayPlanDraft();
  const confirm = useConfirm();
  const moveStatus = useBoardStatusMove(boardScope);
  const setScheduled = useSetScheduled(boardScope);
  const setRepair = useSetRepair(boardScope);
  const setCardOrder = useSetCardOrder(boardScope);
  const updateTruck = useUpdateTruck();
  // The new-task form, opened for one truck (drop on Planned / "+ task").
  const [taskFor, setTaskFor] = useState<BoardTruck | null>(null);
  // A card dropped on another truck: move its trip there (the trip keeps
  // its status; the reassign dialog handles a busy target).
  const [reassign, setReassign] = useState<{
    trip: { id: string; title: string };
    from: BoardTruck;
    to: BoardTruck;
  } | null>(null);
  // The side panel of a card (chat / task / day plan), by truck id so it
  // follows the live board.
  const [panel, setPanel] = useState<{ truckId: string; tab: PlannerTab; date?: string; tripId?: string; parkings?: ParkingDraft[] } | null>(null);
  const panelTruck = panel ? board?.trucks.find((x) => x.id === panel.truckId) ?? null : null;
  // A manager plans the trucks they manage; a teamlead / admin any of them
  // (same rule as the server).
  const canPlan = (truck: BoardTruck) => isLead || truck.manager?.id === me?.id;

  // Unread per truck, as on My Trucks: the live trip's chat, or — no trip —
  // the direct messages with its driver.
  const unreadOf = useMemo(() => {
    const byTruck = new Map((unreadSummary?.items ?? []).map((i) => [i.truckId, i]));
    const byPeer = new Map((dmUnread?.items ?? []).map((c) => [c.user.id, c.unreadCount]));
    return (truck: BoardTruck) =>
      truck.trip
        ? (byTruck.get(truck.id)?.tripUnread?.[truck.trip.id] ?? 0)
        : truck.driver
          ? (byPeer.get(truck.driver.id) ?? 0)
          : 0;
  }, [unreadSummary, dmUnread]);

  const columns = useMemo(
    () => groupBoard(trucks, query, unreadOf),
    [trucks, query, unreadOf],
  );

  const schedule = (truck: BoardTruck, on: boolean) =>
    setScheduled.mutateAsync({ truckId: truck.id, date: board!.now.slice(0, 10), scheduled: on });

  /** Mark under repair or back in work; a truck on a trip stays in its column. */
  const markRepair = (truck: BoardTruck, repair: boolean) =>
    setRepair.mutate(
      { truckId: truck.id, repair },
      {
        onSuccess: () => {
          if (repair && truck.trip) toast.info(t("move.repairKept", { plate: truck.plate }));
        },
        onError: () => toast.error(t("move.repairFailed")),
      },
    );

  const saveOrder = (column: BoardColumn, truckIds: string[]) =>
    setCardOrder.mutate({ column, truckIds }, { onError: () => toast.error(t("order.failed")) });

  /** A card dropped above / below another one of its column: my own order. */
  function reorder(truck: BoardTruck, ref: string, side: "before" | "after") {
    const col = displayColumn(truck);
    // The whole column, not only what the search shows.
    const ids = placeCard(groupBoard(trucks, "", unreadOf)[col], col, truck.id, ref, side);
    if (ids.length > 0) saveOrder(col, ids);
  }

  /** A card dropped on a manager: the truck and its open trips go to them. */
  async function handOver(truck: BoardTruck, managerId: string, name: string) {
    const ok = await confirm({
      title: t("handover.title", { plate: truck.plate }),
      description: t("handover.desc", { name }),
      confirmText: t("handover.confirm"),
    });
    if (!ok) return;
    updateTruck.mutate(
      { id: truck.id, data: { managerId } },
      { onError: () => toast.error(t("handover.failed")) },
    );
  }

  /** A card dropped on another column: a mark, a new task, or a confirmed status change. */
  async function drop(truck: BoardTruck, to: BoardColumn) {
    const move = boardMove(truck, to);
    if (!move) return;
    // Into / out of "Запланована": a mark only, the trip stays as it is.
    if (move.kind === "schedule" || move.kind === "unschedule") {
      try {
        await schedule(truck, move.kind === "schedule");
      } catch {
        toast.error(t("move.scheduleFailed"));
      }
      return;
    }
    if (move.kind === "repair" || move.kind === "repaired") {
      if (move.kind === "repaired" && move.unschedule) void schedule(truck, false).catch(() => undefined);
      markRepair(truck, move.kind === "repair");
      return;
    }
    if (move.kind === "newTask") {
      if (move.unschedule) void schedule(truck, false).catch(() => undefined);
      setTaskFor(truck);
      return;
    }
    await changeStatus(truck, move.status, move.backward, move.unschedule);
  }

  /** Set the current trip's status (drag or the card badge), after asking. */
  async function changeStatus(truck: BoardTruck, status: TripStatus, backward: boolean, unschedule = false) {
    if (!truck.trip) return;
    const ok = await confirm({
      title: t(status === "DELIVERED" ? "move.finishTitle" : "move.title", {
        plate: truck.plate,
      }),
      description: t(backward ? "move.backDesc" : "move.desc", {
        trip: truck.trip.title,
        status: tStatus(status),
      }),
      confirmText: t(status === "DELIVERED" ? "move.finish" : "move.confirm"),
      destructive: backward,
    });
    if (!ok) return;
    if (unschedule) void schedule(truck, false).catch(() => undefined);
    moveStatus.mutate(
      { truckId: truck.id, tripId: truck.trip.id, status },
      { onError: () => toast.error(t("move.failed")) },
    );
  }

  /** The badge menu: back = earlier in the trip's order. */
  const STATUS_ORDER: TripStatus[] = ["ASSIGNED", "ACCEPTED", "ON_WAY", "ON_SITE", "LOADED", "DELIVERED"];
  const pickStatus = (truck: BoardTruck, status: TripStatus) =>
    void changeStatus(
      truck,
      status,
      !!truck.trip && STATUS_ORDER.indexOf(status) < STATUS_ORDER.indexOf(truck.trip.status),
    );

  const { dragged, over, onPointerDown } = useBoardDrag<BoardTruck, DropTarget>({
    targetAt: useCallback(
      (truck, under, y) => dropTargetAt(truck, trucks, under, y),
      [trucks],
    ),
    onDrop: (truck, target) => {
      const [kind, id] = target.split(":");
      if (!id) return void drop(truck, target as BoardColumn);
      if (kind === "before" || kind === "after") return reorder(truck, id, kind);
      if (kind === "manager") {
        const manager = managers?.find((m) => m.id === id);
        return void handOver(truck, id, manager ? fullName(manager) : "");
      }
      const to = trucks?.find((x) => x.id === id);
      if (to && truck.trip) setReassign({ trip: truck.trip, from: truck, to });
    },
  });

  function open(truck: BoardTruck, tab: PlannerTab = "chat", date?: string, tripId?: string) {
    if (isMobile) router.push(`/trucks/${truck.id}`);
    else setPanel({ truckId: truck.id, tab, date, tripId });
  }

  /** A trip dragged to other dates: ask, move, and write to the driver. */
  async function shiftDates(trip: CalendarTrip, moved: CalendarTrip, days: number) {
    const day = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}`;
    const typeLabel = (type: StopType) => tStop(type);
    const changes = moved.stops.flatMap((s, i) => {
      const old = trip.stops[i].windowDate;
      return old && s.windowDate && s.windowDate !== old
        ? [`${stopLabel(s, typeLabel)}: ${day(old)} → ${day(s.windowDate)}`]
        : [];
    });
    const ok = await confirm({
      title: t("shift.title"),
      description: [trip.title, ...changes, "", t("shift.note")].join("\n"),
      confirmText: t("shift.confirm"),
    });
    if (!ok) return;
    shiftTripDates.mutate(
      { tripId: trip.id, days },
      {
        onSuccess: (res) => {
          // Like a day plan: the trip chat if I run the trip, otherwise a direct message.
          enqueueMessage({
            ...(res.managerId === me?.id
              ? { kind: "trip", scopeId: res.id }
              : { kind: "dm", scopeId: res.driverId }),
            content: composeShiftMessage(res, t("shift.message"), typeLabel),
          });
          toast.success(t("shift.done"));
        },
        onError: () => toast.error(t("shift.failed")),
      },
    );
  }

  async function removeDraft(truck: BoardTruck, date: string) {
    const ok = await confirm({
      title: t("dayPlan.deleteTitle"),
      description: `${truck.plate} · ${date.slice(8)}.${date.slice(5, 7)}`,
      confirmText: tActions("delete"),
      destructive: true,
    });
    if (!ok) return;
    deleteDraft.mutate(
      { truckId: truck.id, date },
      {
        onSuccess: () => toast.success(t("dayPlan.deleted")),
        onError: () => toast.error(t("dayPlan.deleteFailed")),
      },
    );
  }

  const calendarTrucks = useMemo(
    () => trucks.filter((x) => matchesBoardTruck(x, query)),
    [trucks, query],
  );

  return (
    <div className="flex h-full flex-col">
      <div className="relative flex flex-wrap items-center gap-3 border-b px-4 py-3 shrink-0">
        {/* Handing trucks to another manager by drag is a teamlead's job. */}
        {isLead && dragged && (
          <ManagerStrip
            managers={managers ?? []}
            currentManagerId={dragged.manager?.id}
            overId={over?.startsWith("manager:") ? over.slice("manager:".length) : null}
          />
        )}
        {/* The sidebar already names the page: the title is for screen readers only. */}
        <h1 className="sr-only">{t("title")}</h1>
        <div role="group" aria-label={t("view.label")} className="flex rounded-lg border bg-muted p-0.5">
          {(Object.keys(VIEWS) as PlannerView[]).map((v) => {
            const Icon = VIEWS[v];
            return (
              <button
                key={v}
                type="button"
                onClick={() => pickView(v)}
                onPointerEnter={v === "map" ? preloadMap : undefined}
                aria-pressed={view === v}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition-colors",
                  view === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {t(`view.${v}`)}
              </button>
            );
          })}
        </div>
        <div
          role="group"
          aria-label={t("scopeLabel")}
          // A lead's choices depend on having own trucks: hold still until known.
          className={cn("flex rounded-lg border bg-muted p-0.5", isLead && !board && "invisible")}
        >
          {scopes.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setScope(s)}
                aria-pressed={scope === s}
                className={cn(
                  "rounded-md px-3 py-1 text-sm transition-colors",
                  scope === s ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(s === "my" ? "scopeMy" : s === "team" ? "team.scope" : "scopeAll")}
              </button>
            ))}
        </div>
        {pickFrom && (
          <ManagerPicker
            allLabel={t(scope === "team" ? "team.whole" : "team.everyone")}
            managers={pickFrom}
            meId={me?.id}
            trucks={scopeTrucks}
            value={managerId}
            onChange={(id) => setPicked({ scope, managerId: id })}
          />
        )}
        <PageSearch
          value={query}
          onChange={setQuery}
          placeholder={t("searchPlaceholder")}
          className="sm:ml-auto"
        />
      </div>

      {view === "map" ? (
        <MapView
          loading={isLoading}
          trucks={calendarTrucks}
          scopes={scopes}
          scope={scope}
          onScope={setScope}
          meId={me?.id}
          canPlan={canPlan}
          onPlan={(truck, parkings) => setPanel({ truckId: truck.id, tab: "plan", parkings })}
        />
      ) : isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : trucks.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t(managerId ? "team.emptyManager" : scope === "my" ? "emptyMy" : scope === "team" ? "team.empty" : "emptyAll")}
        </p>
      ) : view === "calendar" ? (
        <CalendarView
          trucks={calendarTrucks}
          pick={pick}
          groupsFor={mixed ? me?.id : undefined}
          now={board!.now}
          today={board!.now.slice(0, 10)}
          canPlan={canPlan}
          onOpenPlan={(truck, date) => open(truck, "plan", date)}
          onOpenTask={(truck, tripId) => open(truck, "task", undefined, tripId)}
          onShift={shiftDates}
          onDeleteDraft={removeDraft}
          onReassign={(trip, from, to) => setReassign({ trip, from, to })}
        />
      ) : (
        <div className="flex-1 overflow-auto p-4" data-board-scroll>
          <div className="grid min-h-full min-w-[1000px] grid-cols-5 gap-3">
            {BOARD_COLUMNS.map((col) => (
              <section
                key={col}
                aria-label={t(`columns.${col}`)}
                data-board-column={col}
                className={cn(
                  "flex min-h-24 flex-col gap-2.5 self-stretch rounded-xl p-2.5 transition-colors",
                  COLUMN_BG[col],
                  dragged && boardMove(dragged, col) && "ring-1 ring-dashed ring-primary/40",
                  over === col && "bg-primary/10 ring-2 ring-primary/60",
                )}
              >
                <h2 className="flex items-center gap-2 px-1 text-sm font-semibold">
                  <span className={cn("h-2.5 w-2.5 rounded-full", COLUMN_DOT[col])} aria-hidden="true" />
                  {t(`columns.${col}`)}
                  <span className="rounded-full bg-background px-2 text-xs font-normal text-muted-foreground">
                    {columns[col].length}
                  </span>
                  {hasOwnOrder(columns[col], col) && (
                    <button
                      type="button"
                      onClick={() => saveOrder(col, [])}
                      title={t("order.reset")}
                      aria-label={t("order.reset")}
                      className="ml-auto rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      <ListRestart className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </h2>
                {columns[col].length === 0 ? (
                  <p className="px-1 py-3 text-xs text-muted-foreground">{t("emptyColumn")}</p>
                ) : (
                  columns[col].map((truck) => (
                    <div key={truck.id} className="relative">
                      {(over === `before:${truck.id}` || over === `after:${truck.id}`) && (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute inset-x-0 h-1 rounded-full bg-primary",
                            over === `before:${truck.id}` ? "-top-[7px]" : "-bottom-[7px]",
                          )}
                        />
                      )}
                      <TruckCard
                        accent={COLUMN_DOT[col]}
                        truck={truck}
                        now={board!.now}
                        managerName={
                          mixed && truck.manager
                            ? truck.manager.id === me?.id
                              ? t("team.me")
                              : fullName(truck.manager)
                            : undefined
                        }
                        unread={unreadOf(truck)}
                        selected={truck.id === panel?.truckId || truck.id === openId}
                        dragging={dragged?.id === truck.id}
                        dropTarget={over === `truck:${truck.id}`}
                        onOpen={() => open(truck)}
                        onNewTask={!truck.trip ? () => setTaskFor(truck) : undefined}
                        onDayPlan={canPlan(truck) ? () => open(truck, "plan") : undefined}
                        onPointerDown={(e) => onPointerDown(truck, e)}
                        onStatus={(status) => pickStatus(truck, status)}
                        onRepair={(on) => markRepair(truck, on)}
                      />
                    </div>
                  ))
                )}
              </section>
            ))}
          </div>
        </div>
      )}

      {reassign && (
        <ReassignTruckDialog
          key={`${reassign.trip.id}:${reassign.to.id}`}
          trip={{
            id: reassign.trip.id,
            title: reassign.trip.title,
            truck: { id: reassign.from.id, plate: reassign.from.plate },
          }}
          initialTarget={{ id: reassign.to.id, plate: reassign.to.plate }}
          open
          onOpenChange={(v) => !v && setReassign(null)}
        />
      )}

      {taskFor && (
        <NewTripDialog
          key={taskFor.id}
          truckId={taskFor.id}
          defaultDriverId={taskFor.driver?.id}
          showTrigger={false}
          open
          onOpenChange={(v) => !v && setTaskFor(null)}
          onCreated={() => setTaskFor(null)}
        />
      )}

      <Sheet open={!!panelTruck} onOpenChange={(v) => !v && setPanel(null)}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-[min(620px,94vw)]">
          <SheetTitle className="sr-only">{t("truckPanel")}</SheetTitle>
          {panelTruck && board && (
            <PlannerPanel
              key={`${panelTruck.id}:${panel!.tab}:${panel!.date ?? ""}:${panel!.tripId ?? ""}`}
              truck={panelTruck}
              today={board.now.slice(0, 10)}
              date={panel!.date}
              tripId={panel!.tripId}
              initialTab={panel!.tab}
              withParkings={panel!.parkings}
              onNewTask={() => setTaskFor(panelTruck)}
              onOpenTruck={() => {
                setPanel(null);
                setOpenId(panelTruck.id);
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      <Sheet open={!!openId} onOpenChange={(v) => !v && setOpenId(null)}>
        <SheetContent side="right" className="w-full p-0 sm:max-w-[min(760px,90vw)]">
          <SheetTitle className="sr-only">{t("truckPanel")}</SheetTitle>
          {openId && <TruckDetailPanel key={openId} truckId={openId} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}
