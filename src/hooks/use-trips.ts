import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useMessageOutboxItems } from "@/lib/message-outbox";
import { useAuthStore } from "@/store/auth";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { TRIP_STATUS_CLASS } from "@/lib/status-tone";
import {
  flattenInfinitePages,
  patchInfiniteMessage,
} from "@/lib/infinite-messages";

const TRIP_MSG_PAGE_SIZE = 50;

export type TripStatus =
  | "ASSIGNED"
  | "ACCEPTED"
  | "ON_WAY"
  | "ON_SITE"
  | "LOADED"
  | "DELIVERED";

// PARKING / CROSSING came with the planner (see lib/stop-types).
export type StopType = "LOADING" | "UNLOADING" | "WAYPOINT" | "PARKING" | "CROSSING";

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  ASSIGNED: "Assigned",
  ACCEPTED: "Accepted",
  ON_WAY: "On Way",
  ON_SITE: "On Site",
  LOADED: "Loaded",
  DELIVERED: "Delivered",
};

/** Ordered status keys — iterate this for selects instead of Object.keys
 *  (avoids depending on the label record once labels move to i18n). */
export const TRIP_STATUS_KEYS: TripStatus[] = [
  "ASSIGNED",
  "ACCEPTED",
  "ON_WAY",
  "ON_SITE",
  "LOADED",
  "DELIVERED",
];

/** Badge colours per trip status — one colour per status, lib/status-tone. */
export const TRIP_STATUS_COLORS = Object.fromEntries(
  TRIP_STATUS_KEYS.map((status) => [
    status,
    `${TRIP_STATUS_CLASS[status]} rounded-full font-semibold`,
  ]),
) as Record<TripStatus, string>;

export interface TripStop {
  id: string;
  tripId: string;
  type: StopType;
  order: number;
  name: string | null; // мітка для WAYPOINT (напр. "Кастомс")
  address: string | null;
  ref: string | null;
  coords: string | null;
  windowDate: string | null; // "YYYY-MM-DD"
  windowStart: string | null; // "HH:mm"
  windowEnd: string | null; // "HH:mm"
  windowEndDate?: string | null; // "YYYY-MM-DD" when the window runs overnight
}

export interface TripDocument {
  id: string;
  tripId: string;
  fileUrl: string;
  fileName: string;
  fileType: "PHOTO" | "DOCUMENT" | "AUDIO";
  uploadedBy: string;
  createdAt: string;
  signedUrl: string;
}

export interface Trip {
  id: string;
  title: string;
  status: TripStatus;
  truckId: string;
  driverId: string;
  managerId: string;
  companyId: string;
  notes: string | null;
  /** Trip conditions (ADR, TEMPERATURE …), see lib/stop-types. */
  conditions?: string[];
  orderNumber: string | null;
  createdAt: string;
  updatedAt: string;
  chatResetAt: string | null;
  driver: { id: string; firstName: string;
    lastName: string | null; avatar: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null; phone: string | null };
  manager: { id: string; firstName: string; lastName: string | null; avatar: string | null };
  // managerId decides who may delete the trip: the truck's current manager,
  // or a teamlead. Sent by the API so the UI need not ask separately.
  truck: { id: string; plate: string; managerId: string | null };
  stops: TripStop[];
  documents: TripDocument[];
  /** Set → the trip is "Deleted": read-only, never active/current. */
  deletedAt?: string | null;
  deletedBy?: { id: string; firstName: string; lastName: string | null } | null;
}

export interface TripMessageReplyPreview {
  id: string;
  content: string;
  deletedAt: string | null;
  sender: { id: string; firstName: string; lastName: string | null; avatar: string | null };
}

export interface TripDocReplyPreviewLite {
  id: string;
  fileName: string;
  fileType: "PHOTO" | "DOCUMENT" | "AUDIO";
  deletedAt: string | null;
  uploader: { id: string; firstName: string; lastName: string | null; avatar: string | null };
}

export interface TripMessage {
  /** Still in the offline outbox / refused by the server. */
  pending?: boolean;
  failed?: boolean;
  id: string;
  tripId: string;
  senderId: string;
  content: string;
  translatedContent: string | null;
  isRead: boolean;
  isSystem?: boolean;
  createdAt: string;
  deletedAt?: string | null;
  editedAt?: string | null;
  replyToId?: string | null;
  replyTo?: TripMessageReplyPreview | null;
  replyToDocumentId?: string | null;
  replyToDocument?: TripDocReplyPreviewLite | null;
  sender: { id: string; firstName: string;
    lastName: string | null; avatar: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null; role: string };
  // Session participants — used by the realtime layer to drop messages
  // belonging to a session the current user wasn't part of.
  session?: { driverId: string | null; managerId: string | null };
  reactions?: { id: string; userId: string; emoji: string }[];
}

export interface StopFormData {
  type: StopType;
  order?: number;
  name?: string;
  address?: string;
  ref?: string;
  coords?: string;
  windowDate?: string;
  windowStart?: string;
  windowEnd?: string;
  windowEndDate?: string;
}

export interface CreateTripData {
  title: string;
  driverId: string;
  truckId: string;
  notes?: string;
  conditions?: string[];
  orderNumber?: string;
  stops?: StopFormData[];
  /** "Fill from order": same key again returns the trip already created. */
  importKey?: string;
}

/**
 * Scheduled loading date of a trip — the first LOADING stop's `windowDate`
 * ("YYYY-MM-DD"), or null when no loading stop has a date set. Shown in trip
 * lists in place of the technical `createdAt`.
 */
export function tripLoadingDate(trip: Pick<Trip, "stops">): string | null {
  return (
    trip.stops.find((s) => s.type === "LOADING" && s.windowDate)?.windowDate ??
    null
  );
}

// all trips for the company
export function useTrips() {
  return useQuery<Trip[]>({
    queryKey: ["trips"],
    queryFn: async () => {
      const res = await api.get("/trips");
      return res.data;
    },
  });
}

// trips for a specific truck (Chat + Trips tabs in truck detail)
/**
 * Global `tripUpdated` listener. The backend emits it to the company room on
 * any trip change (status, info, driver). Invalidates the trucks lists too so
 * a truck card's trip-status badge updates live — without this only the open
 * chat / Trips tab refreshed, leaving the truck list stale until reload.
 */
export function useTripUpdatedSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = getSocket();
    const onTripUpdated = () => {
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
      queryClient.invalidateQueries({ queryKey: ["trucks-my"] });
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck"] });
    };
    socket.on("tripUpdated", onTripUpdated);
    return () => {
      socket.off("tripUpdated", onTripUpdated);
    };
  }, [queryClient]);
}

export function useTripsByTruck(truckId: string) {
  return useQuery<Trip[]>({
    queryKey: ["trips-by-truck", truckId],
    queryFn: async () => {
      const res = await api.get(`/trips/truck/${truckId}`);
      return res.data;
    },
    enabled: !!truckId,
  });
}

// message history for a trip (loaded once on mount, then WS takes over)
/**
 * Paginated trip-chat history. Same shape as useMessages — flat
 * `data: TripMessage[]` plus fetchOlder / hasOlder controls for the
 * load-older button.
 */
export function useTripMessages(tripId: string) {
  const query = useInfiniteQuery<
    TripMessage[],
    Error,
    InfiniteData<TripMessage[]>,
    readonly ["trip-messages", string],
    string | undefined
  >({
    queryKey: ["trip-messages", tripId] as const,
    queryFn: async ({ pageParam }) => {
      const params: Record<string, string> = {};
      if (pageParam) params.before = pageParam;
      const res = await api.get(`/trips/${tripId}/messages`, { params });
      return res.data as TripMessage[];
    },
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => {
      if (!lastPage || lastPage.length < TRIP_MSG_PAGE_SIZE) return undefined;
      return lastPage[0]?.createdAt;
    },
    enabled: !!tripId,
  });

  const messages = useMemo(
    () => flattenInfinitePages<TripMessage>(query.data),
    [query.data],
  );

  // Unsent messages (offline outbox) ride along after the delivered ones.
  const outbox = useMessageOutboxItems("trip", tripId);
  const me = useAuthStore((s) => s.user);
  const withPending = useMemo(() => {
    if (outbox.length === 0 || !me) return messages;
    const pending = outbox.map(
      (i): TripMessage => ({
        id: `pending:${i.clientId}`,
        tripId,
        translatedContent: null,
        isRead: false,
        content: i.content,
        createdAt: i.createdAt,
        replyToId: i.replyToId,
        replyToDocumentId: i.replyToDocumentId,
        senderId: me.id,
        sender: {
          id: me.id,
          firstName: me.firstName,
          lastName: me.lastName ?? null,
          avatar: me.avatar ?? null,
          role: me.role,
        },
        pending: i.status === "pending",
        failed: i.status === "failed",
      }),
    );
    return [...messages, ...pending];
  }, [messages, outbox, me, tripId]);

  return {
    data: withPending,
    isLoading: query.isLoading,
    error: query.error,
    fetchOlder: query.fetchNextPage,
    hasOlder: !!query.hasNextPage,
    isFetchingOlder: query.isFetchingNextPage,
  };
}

export type SessionEndReason =
  | "DRIVER_CHANGED"
  | "MANAGER_CHANGED"
  | "TRIP_COMPLETED"
  | "TRUCK_CHANGED"
  | "LEGACY_RESET";

export interface ChatArchiveSession {
  id: string;
  tripId: string;
  driverId: string | null;
  managerId: string | null;
  startedAt: string;
  endedAt: string | null;
  endReason: SessionEndReason | null;
  driver: { id: string; firstName: string;
    lastName: string | null; avatar: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null; role: string } | null;
  manager: { id: string; firstName: string;
    lastName: string | null; avatar: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null; role: string } | null;
}

// Closed chat sessions for a trip — visible to managers (all) and to
// participants (only sessions they were part of).
export function useTripChatArchive(tripId: string) {
  return useQuery<ChatArchiveSession[]>({
    queryKey: ["trip-chat-archive", tripId],
    queryFn: async () => {
      const res = await api.get(`/trips/${tripId}/chat/archive`);
      return res.data;
    },
    enabled: !!tripId,
  });
}

// Messages of a specific archived session — read-only.
export function useArchivedSessionMessages(tripId: string, sessionId: string | null) {
  return useQuery<TripMessage[]>({
    queryKey: ["trip-chat-archive-messages", tripId, sessionId],
    queryFn: async () => {
      const res = await api.get(
        `/trips/${tripId}/chat/sessions/${sessionId}/messages`,
      );
      return res.data;
    },
    enabled: !!tripId && !!sessionId,
  });
}

// Delete a single message. Server broadcasts `messageDeleted` so the cache
// patch is also taken care of in the gateway listener — but we invalidate
// here too for the rare case the socket missed the event.
export function useDeleteMessage(tripId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/messages/${id}`);
      return id;
    },
    onSuccess: (id) => {
      // Soft-delete in place so the author sees the same "message deleted"
      // placeholder everyone else gets (via the socket messageDeleted event) —
      // not a silently vanishing row.
      queryClient.setQueryData<InfiniteData<TripMessage[]>>(
        ["trip-messages", tripId],
        (prev) =>
          patchInfiniteMessage(prev, id, (m) => ({
            ...m,
            content: "",
            deletedAt: new Date().toISOString(),
          })),
      );
    },
  });
}

export function useEditTripMessage(tripId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, content }: { id: string; content: string }) => {
      const res = await api.patch(`/messages/${id}`, { content });
      return res.data as TripMessage;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<InfiniteData<TripMessage[]>>(
        ["trip-messages", tripId],
        (prev) =>
          patchInfiniteMessage(prev, updated.id, (m) => ({ ...m, ...updated })),
      );
    },
  });
}

export function useCreateTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateTripData) => {
      const res = await api.post("/trips", data);
      return res.data as Trip;
    },
    onSuccess: (trip) => {
      queryClient.invalidateQueries({
        queryKey: ["trips-by-truck", trip.truckId],
      });
    },
  });
}

// Mark a trip "Deleted" (soft: it stays in the lists, read-only). Refetches
// the company-wide and per-truck lists so the card turns grey.
export function useDeleteTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/trips/${id}`);
      return id;
    },
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck"] });
      queryClient.invalidateQueries({ queryKey: ["trip", id] });
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
      queryClient.invalidateQueries({ queryKey: ["trucks-my"] });
    },
  });
}

// "Restore trip": clears the deleted flag (same rights as deleting).
export function useRestoreTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/trips/${id}/restore`);
      return id;
    },
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck"] });
      queryClient.invalidateQueries({ queryKey: ["trip", id] });
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
      queryClient.invalidateQueries({ queryKey: ["trucks-my"] });
    },
  });
}

export function useUpdateTripStatus(truckId: string) {
  const queryClient = useQueryClient();
  const key = ["trips-by-truck", truckId];
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: TripStatus }) => {
      const res = await api.patch(`/trips/${id}/status`, { status });
      return res.data as Trip;
    },
    // Optimistic — the badge re-colours and re-sections instantly instead of
    // waiting for the server round-trip.
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const prev = queryClient.getQueryData<Trip[]>(key);
      queryClient.setQueryData<Trip[]>(key, (old) =>
        old?.map((t) => (t.id === id ? { ...t, status } : t)),
      );
      return { prev };
    },
    onError: (_e, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(key, ctx.prev);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key });
    },
  });
}

export interface UpdateStopData {
  type: StopType;
  order?: number;
  name?: string;
  address?: string;
  ref?: string;
  coords?: string;
  windowDate?: string;
  windowStart?: string;
  windowEnd?: string;
  windowEndDate?: string;
}

export function useBroadcastToMyTrucks() {
  return useMutation({
    mutationFn: async (content: string) => {
      const res = await api.post("/trips/broadcast", { content });
      return res.data as { sent: number };
    },
  });
}

export function useReassignTrip(truckId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, driverId }: { id: string; driverId: string }) => {
      const res = await api.patch(`/trips/${id}/assign`, { driverId });
      return res.data as Trip;
    },
    onSuccess: (updatedTrip) => {
      // Одразу патчимо кеш щоб не було race condition при ререндері.
      queryClient.setQueryData<Trip[]>(
        ["trips-by-truck", truckId],
        (old = []) =>
          old.map((t) => (t.id === updatedTrip.id ? updatedTrip : t)),
      );
      // Інвалідуємо повідомлення — бекенд поверне лише ті що після chatResetAt.
      queryClient.invalidateQueries({
        queryKey: ["trip-messages", updatedTrip.id],
      });
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck", truckId] });
    },
  });
}

/** 409 body the backend returns when the target truck already runs a trip. */
export interface TargetTruckBusy {
  code: "TARGET_TRUCK_BUSY";
  message: string;
  trip: {
    id: string;
    title: string;
    orderNumber: string | null;
    status: TripStatus;
    driverName: string;
  };
}

export type TruckConflictStrategy = "SWAP" | "COMPLETE_OTHER" | "REASSIGN";

/**
 * Перепризначення рейсу на іншу вантажівку. Водій підтягується за машиною,
 * менеджер лишається той самий. Без `onConflict` сервер відмовляє з 409,
 * якщо цільова машина вже в рейсі.
 */
export function useAssignTruck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      targetTruckId,
      onConflict,
      reassignToTruckId,
    }: {
      id: string;
      targetTruckId: string;
      onConflict?: TruckConflictStrategy;
      /** Третя машина для зустрічного рейсу — лише з onConflict = REASSIGN. */
      reassignToTruckId?: string;
    }) => {
      const res = await api.patch(`/trips/${id}/truck`, {
        truckId: targetTruckId,
        ...(onConflict ? { onConflict } : {}),
        ...(onConflict === "REASSIGN" && reassignToTruckId
          ? { reassignToTruckId }
          : {}),
      });
      return res.data as Trip;
    },
    onSuccess: (updatedTrip) => {
      // Рейс залишає одну машину й сідає на іншу, тож застарілі обидві
      // сторони: списки рейсів, картки траків і лічильники непрочитаного.
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck"] });
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
      queryClient.invalidateQueries({ queryKey: ["unread-summary"] });
      queryClient.invalidateQueries({
        queryKey: ["trip-messages", updatedTrip.id],
      });
    },
  });
}

export function useUpdateTripInfo(truckId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      title,
      notes,
      conditions,
      orderNumber,
      stops,
    }: {
      id: string;
      title?: string;
      notes?: string;
      conditions?: string[];
      orderNumber?: string;
      stops?: UpdateStopData[];
    }) => {
      const res = await api.patch(`/trips/${id}/info`, { title, notes, conditions, orderNumber, stops });
      return res.data as Trip;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck", truckId] });
    },
  });
}
