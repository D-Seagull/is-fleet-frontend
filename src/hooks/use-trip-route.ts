import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { markOf } from "@/components/planner/calendar-parts";
import type { MapStop } from "@/components/planner/parking-map";
import { useTripsByTruck, type TripStop } from "@/hooks/use-trips";
import { mapNoteKeys, useMapNotes } from "@/hooks/use-map-notes";
import { useTruckRoute } from "@/hooks/use-road-places";
import { keepVias, lineUntil, previousUnloading, showVias } from "@/lib/empty-leg";
import { stopLabel } from "@/lib/stop-types";
import {
  HERE,
  anchorVias,
  applyOrder,
  formatCoords,
  fromWaypoints,
  insertVia,
  locateOnLine,
  nextStopId,
  parseCoords,
  waypointsOf,
  type LatLng,
  type RouteNote,
  type Via,
  type Waypoint,
} from "@/lib/road-places";

/** A stop of the route; `at` is null until somebody shows where it is. */
export type RouteStop = Omit<MapStop, "at"> & { at: LatLng | null };
export type RouteRow = Waypoint<RouteStop>;

/** The same after the trip is edited, unlike the id. */
const addressKey = (s: TripStop | undefined) => (s?.address?.trim() ? `${s.type}:${s.address.trim()}` : null);

const onMap = (s: RouteStop): s is MapStop => !!s.at;

/** Closer than this it loads where it unloaded. */
const SAME_PLACE_KM = 0.2;

/**
 * The unloading the truck comes to this trip from. Its place may have been
 * shown by hand on that trip's own map.
 */
export function usePreviousStop(truckId: string | null, tripId: string | undefined, currentId?: string) {
  const { data: trips = [], isLoading } = useTripsByTruck(truckId ?? "");
  const stop = useMemo(() => previousUnloading(trips, tripId, currentId ?? tripId), [trips, tripId, currentId]);
  const unknown = !!stop && !parseCoords(stop.coords);
  const { loading, route } = useMapNotes({ truck: truckId ?? "free", trip: stop?.tripId ?? "none", enabled: unknown });
  const placed = unknown ? (route.placed?.[stop.id] ?? route.placed?.[addressKey(stop) ?? ""]) : undefined;
  const previous = useMemo(
    () => (stop && placed ? { ...stop, coords: formatCoords({ lat: placed[0], lng: placed[1] }) } : stop),
    [stop, placed],
  );
  return { previous, loading: isLoading || loading };
}

/**
 * The truck's road through a trip, as the dispatcher sees and changes it: the
 * stops, the truck's own position, points put in by hand. Shared by the day
 * plan's map window and the planner's map; the trip itself is never changed.
 * Show it once `useMapNotes` has loaded, with a `key` per truck and trip.
 */
export function useTripRoute({
  truckId,
  loaded,
  stops,
  previous = null,
}: {
  /** null = a route of its own, without a truck. */
  truckId: string | null;
  loaded: boolean;
  stops: TripStop[];
  /** Where the truck comes from empty (`usePreviousStop`). */
  previous?: TripStop | null;
}) {
  const t = useTranslations("planner.parkingMap");
  const tStop = useTranslations("common.stopType");

  const notes = useMapNotes(mapNoteKeys(truckId, stops));
  const { route: note, vehicle, saveVehicle: setVehicle, position, savePosition: setPosition } = notes;
  const setNote = (patch: Partial<RouteNote>) => notes.saveRoute({ ...note, ...patch });
  const { placed } = note;

  const ordered = useMemo(() => applyOrder(stops, note.order), [stops, note.order]);
  const nextId = ordered.some((s) => s.id === position?.next) ? position!.next : nextStopId(ordered, loaded);
  const hereAt = position?.at;

  const { allStops, routeStops, previousId } = useMemo(() => {
    const stopOf = (s: TripStop): RouteStop & { type: string } => ({
      id: s.id,
      type: s.type,
      mark: markOf(s),
      label: [stopLabel(s, tStop), s.address].filter(Boolean).join(" · "),
      at: parseCoords(s.coords) ?? placed?.[s.id] ?? placed?.[addressKey(s) ?? ""] ?? null,
    });
    // A crossing without a place says nothing about the road.
    const own = ordered.map(stopOf).filter((s) => s.at || s.type !== "CROSSING");
    const from = previous && own.length ? stopOf(previous) : null;
    const same = !!from?.at && !!own[0].at && locateOnLine(from.at, [own[0].at]).offKm < SAME_PLACE_KM;
    const allStops = from && !same ? [from, ...own] : own;
    const previousId = from && !same ? from.id : undefined;
    if (!hereAt) return { allStops, routeStops: allStops, previousId };
    // Stops behind the truck are not on its way any more.
    const next = allStops.findIndex((s) => s.id === nextId);
    const here: RouteStop = { id: HERE, mark: "truck", label: t("truckNow"), at: hereAt };
    return { allStops, routeStops: [here, ...allStops.slice(Math.max(0, next))], previousId };
  }, [ordered, previous, placed, tStop, t, hereAt, nextId]);

  const vias = useMemo(() => {
    // Without stops the points are the route: it starts at the truck, if known.
    if (!allStops.length) return note.vias.map((v) => ({ ...v, after: hereAt ? HERE : "" }));
    return anchorVias(allStops, showVias(note.vias, previousId), nextId, hereAt);
  }, [note.vias, allStops, previousId, nextId, hereAt]);

  const mapStops = useMemo(() => routeStops.filter(onMap), [routeStops]);
  const rows = useMemo(() => waypointsOf(routeStops, vias), [routeStops, vias]);
  const shownVias = useMemo(() => rows.flatMap((r) => r.via ?? []), [rows]);
  const at = useMemo(
    () => rows.map((r) => (r.stop ?? r.via)!.at).filter((p): p is LatLng => !!p),
    [rows],
  );

  const { data: found, isFetching: routing } = useTruckRoute(at, vehicle);
  const route = at.length > 1 ? (found ?? null) : null;
  const line = route?.line ?? at;
  /** Rows that start the way and stay there. */
  const fixed = rows[0]?.stop && [HERE, previousId].includes(rows[0].stop.id) ? 1 : 0;

  // To the loading the truck goes empty: from the last unloading, or from where it is.
  const empty = useMemo(() => {
    const loading = ordered.find((s) => s.type === "LOADING") ?? ordered[0];
    const goal = rows.findIndex((r) => r.stop && r.stop.id === loading?.id);
    const to = rows[goal]?.stop?.at;
    if (!fixed || goal < 1 || !to || !rows[0].stop?.at || !route) return null;
    const legs = rows.slice(0, goal).filter((r) => (r.stop ?? r.via)!.at).length;
    return {
      km: route.legs.slice(0, legs).reduce((sum, l) => sum + l.km, 0),
      line: lineUntil(route.line, to),
    };
  }, [ordered, rows, fixed, route]);

  /** Points out of sight now are kept with the rest. */
  const saveVias = (next: Via[], patch?: Partial<RouteNote>) =>
    setNote({ ...patch, vias: keepVias(next, [...vias, ...note.vias], shownVias, previousId) });

  return {
    position,
    setHere: (p: LatLng | null) => setPosition(p && { at: p, time: Date.now(), next: null }),
    setNext: (next: string) => position && setPosition({ ...position, next }),
    nextId,
    vehicle,
    setVehicle,
    /** The trip's own. */
    allStops: allStops.filter((s) => s.id !== previousId),
    previousId,
    fixed,
    /** The way to the loading, a part of `route`; null = none, or not known. */
    empty,
    mapStops,
    missing: routeStops.filter((s) => !s.at),
    /** Those on the present way; points behind the truck are only kept. */
    vias: shownVias,
    rows,
    route,
    routing,
    line,
    /** Changes with the route itself, not with each point moved by hand. */
    fitKey:
      (mapStops.length ? mapStops.map((s) => s.at) : at).map(([lat, lng]) => formatCoords({ lat, lng })).join() +
      !!route,
    /** Put a stop without coordinates on the map. */
    place: (id: string, p: LatLng) => {
      const byAddress = addressKey([...stops, ...(previous ? [previous] : [])].find((s) => s.id === id));
      setNote({ placed: { ...placed, [id]: p, ...(byAddress && { [byAddress]: p }) } });
    },
    /** The line was taken at `grab` and dropped at `p`; a new point is its own `grab`. */
    addVia: (grab: LatLng, p: LatLng, label?: string) =>
      saveVias(insertVia(mapStops, vias, line, grab, { id: crypto.randomUUID(), at: p, label })),
    /** At the end of the way (a route without a trip is entered in order). */
    appendVia: (p: LatLng, label?: string) =>
      saveVias([...vias, { id: crypto.randomUUID(), at: p, label, after: routeStops.at(-1)?.id ?? "" }]),
    moveVia: (id: string, p: LatLng) =>
      saveVias(vias.map((v) => (v.id === id ? { ...v, at: p, label: undefined } : v))),
    removeVia: (id: string) => saveVias(vias.filter((v) => v.id !== id)),
    /** Row `from` takes the place of row `to`; where the way starts stays first. */
    moveRow: (from: number, to: number) => {
      if (from < fixed || to < fixed || from === to || !rows[from] || !rows[to]) return;
      const next = [...rows];
      next.splice(to, 0, ...next.splice(from, 1));
      const moved = fromWaypoints(next);
      const order = moved.order.filter((id) => id !== HERE && id !== previousId);
      // Stops behind the truck keep their order too.
      const behind = allStops.map((s) => s.id).filter((id) => id !== previousId && !order.includes(id));
      saveVias(moved.vias, { order: [...behind, ...order] });
    },
    changed: vias.length > 0 || !!note.order?.length,
    reset: () => setNote({ vias: [], order: undefined }),
  };
}

export type TripRoute = ReturnType<typeof useTripRoute>;
