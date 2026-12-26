import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { UNREAD_QUERY_KEY } from "@/hooks/use-unread";
import type { TripStatus } from "@/hooks/use-trips";
import { idleTruckIdForDriver, withLastMessageAt } from "@/lib/my-trucks-order";

export type TruckStatus = "AVAILABLE" | "ON_TRIP" | "REPAIR";

export interface Truck {
  id: string;
  plate: string;
  status: TruckStatus;
  companyId: string;
  currentDriverId: string | null;
  currentDriver: {
    id: string;
    firstName: string;
    lastName: string | null;
    phone: string;
    avatar?: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null;
    /** Last time the driver had a live connection (My Trucks only). */
    lastSeenAt?: string | null;
  } | null;
  managerId: string | null;
  manager: {
    id: string;
    firstName: string;
    lastName: string | null;
    avatar: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null;
  } | null;
  truckNotes: { content: string; createdAt: string }[];
  /** Активний тріп (не DELIVERED), якщо є. Повертається лише з /trucks/my. */
  trips?: {
    id: string;
    status: TripStatus;
    atUnloading?: boolean;
    orderNumber?: string | null;
  }[];
  /** Newest chat message/file the caller can read (/trucks/my only); null = none. */
  lastMessageAt?: string | null;
}

export interface TruckNote {
  id: string;
  truckId: string;
  content: string;
  createdAt: string;
  user: { id: string; firstName: string;
    lastName: string | null; avatar: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null; role: string };
}

export interface Driver {
  id: string;
  firstName: string;
    lastName: string | null;
    avatar: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null;
  email: string;
  phone?: string | null;
  role: string;
  currentTruck: { id: string; plate: string } | null;
}

export function useTrucks() {
  return useQuery<Truck[]>({
    queryKey: ["trucks"],
    queryFn: async () => {
      const res = await api.get("/trucks");
      return res.data;
    },
  });
}

export function useTruck(id: string) {
  return useQuery<Truck>({
    queryKey: ["trucks", id],
    queryFn: async () => {
      const res = await api.get(`/trucks/${id}`);
      return res.data;
    },
    enabled: !!id,
  });
}

export function useCreateTruck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { plate: string; currentDriverId?: string }) => {
      const res = await api.post("/trucks", data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
    },
  });
}

export function useUpdateTruck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: { plate?: string; status?: TruckStatus; currentDriverId?: string | null; managerId?: string | null };
    }) => {
      const res = await api.patch(`/trucks/${id}`, data);
      return res.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
      queryClient.invalidateQueries({ queryKey: ["trucks", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["trucks-my"] });
      // A manager (or driver) change cascades to the truck's trips
      // (Trip.managerId). Refresh the truck's trips right here so the chat
      // panel's `isActiveParticipant` picks up the new manager immediately —
      // otherwise it stayed stale until a socket event or a full page reload.
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["trips"] });
    },
  });
}

/**
 * Listen for `truckChanged` socket events emitted when a manager reassigns
 * a driver between trucks (or detaches/attaches one). Invalidates every cache
 * touched by that change so all managers — including the one who didn't
 * trigger the action — see the move immediately.
 */
export function useTruckChangedSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = getSocket();
    const onTruckChanged = () => {
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
      queryClient.invalidateQueries({ queryKey: ["trucks-my"] });
      queryClient.invalidateQueries({ queryKey: ["trucks-deactivated"] });
      queryClient.invalidateQueries({ queryKey: ["drivers"] });
      queryClient.invalidateQueries({ queryKey: ["drivers-deactivated"] });
      queryClient.invalidateQueries({ queryKey: ["trips"] });
      queryClient.invalidateQueries({ queryKey: ["trips-by-truck"] });
      queryClient.invalidateQueries({ queryKey: UNREAD_QUERY_KEY });
    };
    socket.on("truckChanged", onTruckChanged);
    return () => {
      socket.off("truckChanged", onTruckChanged);
    };
  }, [queryClient]);
}

export function useDeleteTruck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/trucks/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
      queryClient.invalidateQueries({ queryKey: ["trucks-deactivated"] });
    },
  });
}

export function useTruckNotes(truckId: string) {
  return useQuery<TruckNote[]>({
    queryKey: ["truck-notes", truckId],
    queryFn: async () => {
      const res = await api.get(`/trucks/${truckId}/notes`);
      return res.data;
    },
    enabled: !!truckId,
  });
}

export function useCreateTruckNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      truckId,
      content,
    }: {
      truckId: string;
      content: string;
    }) => {
      const res = await api.post(`/trucks/${truckId}/notes`, { content });
      return res.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["truck-notes", variables.truckId],
      });
    },
  });
}

export function useDeleteTruckNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      noteId,
    }: {
      noteId: string;
      truckId: string;
    }) => {
      await api.delete(`/trucks/notes/${noteId}`);
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["truck-notes", variables.truckId],
      });
    },
  });
}

export const MY_TRUCKS_QUERY_KEY = ["trucks-my"] as const;

/** A new chat message for this truck: lift it to the top of My Trucks. */
export function bumpMyTruck(
  queryClient: ReturnType<typeof useQueryClient>,
  truckId: string | null | undefined,
  at?: string | null,
) {
  if (!truckId) return;
  queryClient.setQueryData<Truck[]>(MY_TRUCKS_QUERY_KEY, (prev) =>
    withLastMessageAt(prev, truckId, at || new Date().toISOString()),
  );
  // Safety net: a few seconds later the server's order replaces the local
  // guess (one refetch for a burst of messages).
  if (reconcileTimer) clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(() => {
    reconcileTimer = null;
    void queryClient.invalidateQueries({ queryKey: MY_TRUCKS_QUERY_KEY });
  }, RECONCILE_MS);
}
/** A DM with a driver lifts their truck when it has no trip (its chat is that DM). */
export function bumpMyTruckByDriver(
  queryClient: ReturnType<typeof useQueryClient>,
  driverId: string | null | undefined,
  at?: string | null,
) {
  const truckId = idleTruckIdForDriver(
    queryClient.getQueryData<Truck[]>(MY_TRUCKS_QUERY_KEY),
    driverId,
  );
  if (truckId) bumpMyTruck(queryClient, truckId, at);
}
const RECONCILE_MS = 4000;
let reconcileTimer: ReturnType<typeof setTimeout> | null = null;

export function useMyTrucks() {
  return useQuery<Truck[]>({
    queryKey: ["trucks-my"],
    queryFn: async () => {
      const res = await api.get("/trucks/my");
      return res.data;
    },
  });
}

export function useDeactivatedTrucks() {
  return useQuery<Truck[]>({
    queryKey: ["trucks-deactivated"],
    queryFn: async () => {
      const res = await api.get("/trucks/deactivated");
      return res.data;
    },
  });
}

export function useActivateTruck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.patch(`/trucks/${id}/activate`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trucks"] });
      queryClient.invalidateQueries({ queryKey: ["trucks-deactivated"] });
    },
  });
}

export function useDrivers() {
  return useQuery<Driver[]>({
    queryKey: ["drivers"],
    queryFn: async () => {
      const res = await api.get("/users");
      return (res.data as Driver[]).filter((u) => u.role === "DRIVER");
    },
  });
}
