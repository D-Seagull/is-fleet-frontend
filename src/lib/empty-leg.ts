import type { Trip, TripStop } from "@/hooks/use-trips";
import { locateOnLine, type LatLng, type Via } from "@/lib/road-places";

/** The truck's trips in the order it drives them: the current one, then those waiting, oldest first. */
export const openTrips = (trips: Trip[], currentId: string | undefined): Trip[] =>
  trips
    .filter((x) => x.status !== "DELIVERED" && !x.deletedAt)
    .sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId) || a.createdAt.localeCompare(b.createdAt));

/** Where the truck comes from empty: the last unloading of the trip before `tripId`. */
export function previousUnloading(trips: Trip[], tripId: string | undefined, currentId = tripId): TripStop | null {
  const open = openTrips(trips, currentId);
  const at = open.findIndex((x) => x.id === tripId);
  if (at < 0) return null;
  const before =
    open[at - 1] ??
    trips
      .filter((x) => x.status === "DELIVERED" && !x.deletedAt && x.createdAt < open[at].createdAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const stops = [...(before?.stops ?? [])].sort((a, b) => a.order - b.order);
  return stops.findLast((s) => s.type === "UNLOADING") ?? null;
}

/**
 * Points of the empty leg are kept as "before all the stops" (`after: ""`): the
 * trip before can change, the points stay, and the phone reads them too.
 */
export const showVias = (vias: Via[], previousId: string | undefined): Via[] =>
  previousId ? vias.map((v) => (v.after ? v : { ...v, after: previousId })) : vias;

/**
 * What to keep after a change. Points not on the present way (behind the
 * truck) are not in `next` or were never shown: they stay for good. Only
 * those that were in sight can be taken off.
 */
export function keepVias(next: Via[], all: Via[], shown: Via[], previousId: string | undefined): Via[] {
  const seen = new Set([...next, ...shown].map((v) => v.id));
  const hidden = all.filter((v) => !seen.has(v.id) && seen.add(v.id));
  return [...next, ...hidden].map((v) => (previousId && v.after === previousId ? { ...v, after: "" } : v));
}

/** The line from its start to the place on it nearest to `to`. */
export function lineUntil(line: LatLng[], to: LatLng): LatLng[] {
  const { atKm } = locateOnLine(to, line);
  let km = 0;
  for (let i = 1; i < line.length; i++) {
    km += locateOnLine(line[i], [line[i - 1], line[i]]).atKm;
    if (km >= atKm) return [...line.slice(0, i), to];
  }
  return line;
}
