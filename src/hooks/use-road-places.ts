import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { SavedParking } from "@/lib/day-plan";
import type { LatLng, RoadPlace } from "@/lib/road-places";

/** Truck parkings, rest areas and industrial zones within `km` of the line. */
export function useRoadPlaces(line: LatLng[], km: number, ready: boolean) {
  return useQuery<{ truncated: boolean; places: RoadPlace[] }>({
    queryKey: ["road-places", line, km],
    queryFn: async () =>
      // One known point = the places around it (the server wants a line).
      (await api.post("/road-places/along", { line: line.length === 1 ? [line[0], line[0]] : line, km })).data,
    enabled: ready && line.length > 0,
    // The copy is refreshed once a week.
    staleTime: 60 * 60_000,
    placeholderData: keepPreviousData,
  });
}

export interface TruckRoute {
  line: LatLng[];
  km: number;
  minutes: number;
}

/** The truck's road through the stops; null = not available, draw a straight line. */
export function useTruckRoute(points: LatLng[]) {
  return useQuery<TruckRoute | null>({
    queryKey: ["truck-route", points],
    queryFn: async () => (await api.post("/road-places/route", { points })).data.route,
    enabled: points.length > 1,
    // Each question counts against the monthly free limit.
    staleTime: 60 * 60_000,
    gcTime: 60 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
    // While the point is being moved the old road stays on the map.
    placeholderData: keepPreviousData,
  });
}

/** What people say about a place. */
export interface PlaceFacts {
  kind: SavedParking["kind"];
  fee: boolean | null;
  guarded: boolean;
}

/**
 * Save a place for the whole company. `position` = coordinates or a Google
 * Maps link; the same spot again comes back with `created: false`.
 */
export function useSavePlace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (p: PlaceFacts & { position: string; name: string }) =>
      (await api.post("/road-places/saved", p)).data as { created: boolean; parking: SavedParking },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["saved-parkings"] }),
  });
}

export function useUpdatePlace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...facts }: Partial<PlaceFacts> & { id: string }) =>
      (await api.patch(`/road-places/saved/${id}`, facts)).data as SavedParking,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["saved-parkings"] }),
  });
}
