import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { markOf } from "@/components/planner/calendar-parts";
import type { MapStop } from "@/components/planner/parking-map";
import type { TripStop } from "@/hooks/use-trips";
import { useTruckRoute } from "@/hooks/use-road-places";
import { stopLabel } from "@/lib/stop-types";
import {
  HERE,
  anchorVias,
  applyOrder,
  formatCoords,
  fromWaypoints,
  insertVia,
  loadPosition,
  loadRoute,
  loadVehicle,
  nextStopId,
  parseCoords,
  storePosition,
  storeRoute,
  storeVehicle,
  waypointsOf,
  type LatLng,
  type RouteNote,
  type TruckPosition,
  type Vehicle,
  type Waypoint,
} from "@/lib/road-places";

/** A stop of the route; `at` is null until somebody shows where it is. */
export type RouteStop = Omit<MapStop, "at"> & { at: LatLng | null };
export type RouteRow = Waypoint<RouteStop>;

/** The same after the trip is edited, unlike the id. */
const addressKey = (s: TripStop | undefined) => (s?.address?.trim() ? `${s.type}:${s.address.trim()}` : null);

const onMap = (s: RouteStop): s is MapStop => !!s.at;

/**
 * The truck's road through a trip, as the dispatcher sees and changes it: the
 * stops, the truck's own position, points put in by hand. Shared by the day
 * plan's map window and the planner's map; kept in this browser, the trip is
 * never changed. Give the component a `key` per truck and trip.
 */
export function useTripRoute({
  truckId,
  loaded,
  stops,
}: {
  /** null = a route of its own, without a truck. */
  truckId: string | null;
  loaded: boolean;
  stops: TripStop[];
}) {
  const t = useTranslations("planner.parkingMap");
  const tStop = useTranslations("common.stopType");

  const truckKey = truckId ?? "free";
  const tripKey = stops[0]?.tripId ?? truckKey;
  /** Notes used to be kept by the first stop, whose id changes with each edit. */
  const oldKey = stops[0]?.id;
  const [note, setNoteState] = useState<RouteNote>(
    () => loadRoute(tripKey) ?? (oldKey ? loadRoute(oldKey) : undefined) ?? { vias: [] },
  );
  const setNote = (patch: Partial<RouteNote>) => {
    const next = { ...note, ...patch };
    setNoteState(next);
    storeRoute(tripKey, next);
    if (oldKey) storeRoute(oldKey, { vias: [] });
  };
  const { placed } = note;

  const [vehicle, setVehicleState] = useState(() => loadVehicle(truckKey));
  const setVehicle = (v: Vehicle) => {
    setVehicleState(v);
    storeVehicle(truckKey, v);
  };

  /** Where the truck is now: the route starts there instead of the first stop. */
  const [position, setPositionState] = useState(() => loadPosition(truckKey));
  const setPosition = (p: TruckPosition | null) => {
    setPositionState(p);
    storePosition(truckKey, p);
  };

  const ordered = useMemo(() => applyOrder(stops, note.order), [stops, note.order]);
  const nextId = ordered.some((s) => s.id === position?.next) ? position!.next : nextStopId(ordered, loaded);
  const hereAt = position?.at;

  const { allStops, routeStops } = useMemo(() => {
    const allStops = ordered
      .map((s): RouteStop & { type: string } => ({
        id: s.id,
        type: s.type,
        mark: markOf(s),
        label: [stopLabel(s, tStop), s.address].filter(Boolean).join(" · "),
        at: parseCoords(s.coords) ?? placed?.[s.id] ?? placed?.[addressKey(s) ?? ""] ?? null,
      }))
      // A crossing without a place says nothing about the road.
      .filter((s) => s.at || s.type !== "CROSSING");
    if (!hereAt) return { allStops, routeStops: allStops };
    // Stops behind the truck are not on its way any more.
    const from = allStops.findIndex((s) => s.id === nextId);
    const here: RouteStop = { id: HERE, mark: "truck", label: t("truckNow"), at: hereAt };
    return { allStops, routeStops: [here, ...allStops.slice(Math.max(0, from))] };
  }, [ordered, placed, tStop, t, hereAt, nextId]);

  const vias = useMemo(() => {
    // Without stops the points are the route: it starts at the truck, if known.
    if (!allStops.length) return note.vias.map((v) => ({ ...v, after: hereAt ? HERE : "" }));
    return anchorVias(allStops, note.vias, nextId, hereAt);
  }, [note.vias, allStops, nextId, hereAt]);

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

  return {
    position,
    setHere: (p: LatLng | null) => setPosition(p && { at: p, time: Date.now(), next: null }),
    setNext: (next: string) => position && setPosition({ ...position, next }),
    nextId,
    vehicle,
    setVehicle,
    allStops,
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
      const byAddress = addressKey(stops.find((s) => s.id === id));
      setNote({ placed: { ...placed, [id]: p, ...(byAddress && { [byAddress]: p }) } });
    },
    /** The line was taken at `grab` and dropped at `p`; a new point is its own `grab`. */
    addVia: (grab: LatLng, p: LatLng, label?: string) =>
      setNote({ vias: insertVia(mapStops, vias, line, grab, { id: crypto.randomUUID(), at: p, label }) }),
    /** At the end of the way (a route without a trip is entered in order). */
    appendVia: (p: LatLng, label?: string) =>
      setNote({
        vias: [...vias, { id: crypto.randomUUID(), at: p, label, after: routeStops.at(-1)?.id ?? "" }],
      }),
    moveVia: (id: string, p: LatLng) =>
      setNote({ vias: vias.map((v) => (v.id === id ? { ...v, at: p, label: undefined } : v)) }),
    removeVia: (id: string) => setNote({ vias: vias.filter((v) => v.id !== id) }),
    /** Row `from` takes the place of row `to`; the truck itself stays first. */
    moveRow: (from: number, to: number) => {
      const first = position ? 1 : 0;
      if (from < first || to < first || from === to || !rows[from] || !rows[to]) return;
      const next = [...rows];
      next.splice(to, 0, ...next.splice(from, 1));
      const { order, vias } = fromWaypoints(next);
      setNote({ vias, order: order.filter((id) => id !== HERE) });
    },
    changed: vias.length > 0 || !!note.order?.length,
    reset: () => setNote({ vias: [], order: undefined }),
  };
}

export type TripRoute = ReturnType<typeof useTripRoute>;
