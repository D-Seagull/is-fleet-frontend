import { MAX_PARKINGS, emptyParking, type ParkingDraft, type SavedParking } from "@/lib/day-plan";

/** [lat, lng] in degrees. */
export type LatLng = [number, number];

export type RoadPlaceKind = "PARKING" | "REST_AREA" | "INDUSTRIAL";

/** A place from our copy of OpenStreetMap (POST /road-places/along). */
export interface RoadPlace {
  id: string;
  kind: RoadPlaceKind;
  country: string;
  lat: number;
  lng: number;
  name: string | null;
  /** Truck places. */
  capacity: number | null;
  /** null = not known. */
  fee: boolean | null;
  guarded: boolean | null;
  amenities: string[];
  openingHours: string | null;
  offKm: number;
  atKm: number;
}

/**
 * What a place is for the dispatcher: one colour each. "unknown" = nobody said
 * whether it costs anything; most rest areas are like that in OSM.
 */
export const CATEGORIES = ["free", "paid", "unknown", "industrial"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Map colours: the map is light in both themes, so these don't switch. */
export const CATEGORY_COLOR: Record<Category, string> = {
  free: "#15803d",
  paid: "#1d4ed8",
  unknown: "#475569",
  industrial: "#7c3aed",
};

export interface MapPlace {
  id: string;
  category: Category;
  /** Saved by the company's people, not just found in OSM. */
  confirmed: boolean;
  /** Row of the saved parking, when confirmed. */
  savedId: string | null;
  /** A rest area or lay-by: OSM doesn't say that trucks may stop. */
  restArea: boolean;
  lat: number;
  lng: number;
  name: string;
  address: string;
  capacity: number | null;
  fee: boolean | null;
  guarded: boolean;
  amenities: string[];
  openingHours: string | null;
  /** From the route, and along it from the start (km). */
  offKm: number;
  atKm: number;
}

/** "48.74, 7.36" (also ";" or a space between) → a point; null if it isn't one. */
export function parseCoords(text: string | null | undefined): LatLng | null {
  const m = text?.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

/** The way coordinates are kept in plans and stops. */
export const formatCoords = (p: { lat: number; lng: number }) =>
  `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

const KM_PER_DEG = 111.32;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** How far a point is from the line, and how far along it (km). Same maths as the server's. */
export function locateOnLine(p: LatLng, line: LatLng[]): { offKm: number; atKm: number } {
  const k = KM_PER_DEG * Math.cos(rad(p[0]));
  const xy = (q: LatLng) => [(q[1] - p[1]) * k, (q[0] - p[0]) * KM_PER_DEG];
  if (line.length === 1) return { offKm: Math.hypot(...xy(line[0])), atKm: 0 };
  let best = { offKm: Infinity, atKm: 0 };
  let start = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = xy(line[i - 1]);
    const [bx, by] = xy(line[i]);
    const len = Math.hypot(bx - ax, by - ay);
    const t = len ? Math.min(1, Math.max(0, -(ax * (bx - ax) + ay * (by - ay)) / len ** 2)) : 0;
    const offKm = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
    if (offKm < best.offKm) best = { offKm, atKm: start + t * len };
    start += len;
  }
  return best;
}

export function categoryOf(p: { kind: string; fee: boolean | null }): Category {
  if (p.kind === "INDUSTRIAL") return "industrial";
  return p.fee === null ? "unknown" : p.fee ? "paid" : "free";
}

const fromRoad = (p: RoadPlace): MapPlace => ({
  id: p.id,
  category: categoryOf(p),
  confirmed: false,
  savedId: null,
  restArea: p.kind === "REST_AREA",
  lat: p.lat,
  lng: p.lng,
  name: p.name ?? "",
  address: "",
  capacity: p.capacity,
  fee: p.fee,
  guarded: p.guarded === true,
  amenities: p.amenities,
  openingHours: p.openingHours,
  offKm: p.offKm,
  atKm: p.atKm,
});

/** A saved parking this close to an OSM one is the same place. */
const SAME_KM = 0.15;

/**
 * Everything within `km` of the line, in the order it comes on the way: the
 * confirmed (saved) places and the OSM ones they don't already cover. What a
 * saved place doesn't say (fee, showers…) is taken from its OSM twin.
 */
export function placesNear(
  line: LatLng[],
  km: number,
  road: RoadPlace[],
  saved: SavedParking[],
): MapPlace[] {
  if (!line.length) return [];
  const osm = road.map(fromRoad).filter((p) => p.offKm <= km);
  const covered = new Set<string>();
  const confirmed: MapPlace[] = [];
  for (const s of saved) {
    const at = parseCoords(s.coords);
    if (!at) continue;
    const { offKm, atKm } = locateOnLine(at, line);
    if (offKm > km) continue;
    const industrial = s.kind === "INDUSTRIAL";
    let twin: MapPlace | null = null;
    let best = SAME_KM;
    for (const p of osm) {
      if ((p.category === "industrial") !== industrial) continue;
      if (Math.abs(p.lat - at[0]) > 0.002) continue;
      const d = locateOnLine([p.lat, p.lng], [at]).offKm;
      if (d >= SAME_KM) continue;
      covered.add(p.id);
      if (d < best) [twin, best] = [p, d];
    }
    const fee = s.fee ?? twin?.fee ?? null;
    confirmed.push({
      id: `saved:${s.id}`,
      category: categoryOf({ kind: s.kind, fee }),
      confirmed: true,
      savedId: s.id,
      restArea: false,
      lat: at[0],
      lng: at[1],
      name: s.name,
      address: s.address ?? "",
      capacity: twin?.capacity ?? null,
      fee,
      guarded: s.guarded,
      amenities: twin?.amenities ?? [],
      openingHours: twin?.openingHours ?? null,
      offKm,
      atKm,
    });
  }
  return [...confirmed, ...osm.filter((p) => !covered.has(p.id))].sort(
    (a, b) => a.atKm - b.atKm || a.offKm - b.offKm,
  );
}

export interface PlaceFilter {
  categories: Category[];
  shower: boolean;
  toilets: boolean;
  /** Only the confirmed ones. */
  confirmed: boolean;
}

/** Industrial zones are a hint, not a parking: off until asked for. */
export const DEFAULT_FILTER: PlaceFilter = {
  categories: CATEGORIES.filter((c) => c !== "industrial"),
  shower: false,
  toilets: false,
  confirmed: false,
};

export function filterPlaces(places: MapPlace[], f: PlaceFilter): MapPlace[] {
  return places.filter(
    (p) =>
      f.categories.includes(p.category) &&
      (!f.confirmed || p.confirmed) &&
      (!f.shower || p.amenities.includes("shower")) &&
      (!f.toilets || p.amenities.includes("toilets")),
  );
}

export const toParkingDraft = (p: MapPlace): ParkingDraft => ({
  name: p.name,
  address: p.address,
  coords: formatCoords(p),
  guarded: p.guarded,
});

/** The same spot (names repeat: OSM is full of "TIR"). */
const isAt = (k: ParkingDraft, p: { lat: number; lng: number }) => {
  const at = parseCoords(k.coords);
  return !!at && locateOnLine(at, [[p.lat, p.lng]]).offKm < 0.02;
};

/** Is this place among the plan's parkings? */
export const inPlan = (p: MapPlace, parkings: ParkingDraft[]): boolean =>
  parkings.some((k) => isAt(k, p));

const isBlank = (k: ParkingDraft) => !k.name.trim() && !k.address.trim() && !k.coords.trim();

/** Into the first empty row of the form, else as one more option. */
export function addParking(parkings: ParkingDraft[], p: ParkingDraft): ParkingDraft[] {
  const blank = parkings.findIndex(isBlank);
  if (blank >= 0) return parkings.map((k, i) => (i === blank ? p : k));
  return parkings.length < MAX_PARKINGS ? [...parkings, p] : parkings;
}

/** Take the parking at this spot out; the form keeps at least one row. */
export function removeParkingAt(
  parkings: ParkingDraft[],
  p: { lat: number; lng: number },
): ParkingDraft[] {
  const left = parkings.filter((k) => !isAt(k, p));
  return left.length ? left : [emptyParking()];
}

/** Saved parkings by name or coordinates: every word typed has to be there. */
export function searchSaved(parkings: SavedParking[], query: string): SavedParking[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return parkings;
  return parkings.filter((p) => {
    const text = `${p.name} ${p.address ?? ""} ${p.coords ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** A point the dispatcher put on the route: the road has to pass through it. */
export interface Via {
  id: string;
  at: LatLng;
  /** The trip's stop it comes after. */
  after: string;
}

export interface Waypoint {
  /** Set for a trip's stop. */
  stopId: string | null;
  viaId: string | null;
  at: LatLng;
}

/** The stops with the dispatcher's points between them, in driving order. */
export function waypointsOf(stops: { id: string; at: LatLng }[], vias: Via[]): Waypoint[] {
  return stops.flatMap((s) => [
    { stopId: s.id, viaId: null, at: s.at },
    ...vias
      .filter((v) => v.after === s.id)
      .map((v) => ({ stopId: null, viaId: v.id, at: v.at })),
  ]);
}

/**
 * Add a point to the route. `grab` = where on the line it was pulled from (or
 * the point itself): it goes between the waypoints around that place.
 */
export function insertVia(
  stops: { id: string; at: LatLng }[],
  vias: Via[],
  line: LatLng[],
  grab: LatLng,
  via: { id: string; at: LatLng },
): Via[] {
  if (!stops.length) return vias;
  const way = waypointsOf(stops, vias);
  const from = locateOnLine(grab, line).atKm;
  let i = 0;
  // The last waypoint stays last, however far the point is.
  while (i + 1 < way.length - 1 && locateOnLine(way[i + 1].at, line).atKm <= from) i++;
  const prev = way[i];
  if (prev.stopId) return [{ ...via, after: prev.stopId }, ...vias];
  const k = vias.findIndex((v) => v.id === prev.viaId);
  return [...vias.slice(0, k + 1), { ...via, after: vias[k].after }, ...vias.slice(k + 1)];
}

const ROUTES_KEY = "parking-map-routes";
const ROUTES_KEPT = 30;

type SavedRoute = { trip: string; vias: Via[] };

const readRoutes = (): SavedRoute[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(ROUTES_KEY) ?? "[]");
    return Array.isArray(list) ? (list as SavedRoute[]) : [];
  } catch {
    return [];
  }
};

/** The route changed by hand for this trip, kept in this browser. */
export const loadVias = (trip: string): Via[] =>
  readRoutes().find((r) => r.trip === trip)?.vias ?? [];

export function storeVias(trip: string, vias: Via[]) {
  const rest = readRoutes().filter((r) => r.trip !== trip);
  try {
    localStorage.setItem(
      ROUTES_KEY,
      JSON.stringify([...(vias.length ? [{ trip, vias }] : []), ...rest].slice(0, ROUTES_KEPT)),
    );
  } catch {
    // Storage is full or blocked: the route lives until the window closes.
  }
}
