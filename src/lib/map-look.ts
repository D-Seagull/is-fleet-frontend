/** The key of Google's map; the browser shows it anyway, Google lets it work only on our site. */
export const GOOGLE_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? "";
/** Without a key Google draws only a trial map, good for a look while developing. */
export const HAS_GOOGLE = !!GOOGLE_KEY || process.env.NODE_ENV === "development";

/** "truck" and "satellite" are HERE's, as the server names them; "osm" = the free map, with house numbers. */
export type MapView = "google" | "googleSatellite" | "truck" | "satellite" | "osm";
export const MAP_VIEWS: readonly MapView[] = HAS_GOOGLE
  ? ["google", "googleSatellite", "truck", "osm"]
  : ["truck", "satellite", "osm"];
export const isGoogle = (view: MapView) => view === "google" || view === "googleSatellite";
export const SATELLITE: MapView = HAS_GOOGLE ? "googleSatellite" : "satellite";

export interface MapLook {
  view: MapView;
  /** Weight, height and other truck signs. */
  signs: boolean;
  /** Jams of this minute. */
  traffic: boolean;
}

export const DEFAULT_LOOK: MapLook = { view: MAP_VIEWS[0], signs: true, traffic: false };
const KEY = "planner.map.look";

/** What this person chose last time on this computer. */
export function loadLook(): MapLook {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<MapLook>;
    return {
      view: MAP_VIEWS.find((v) => v === kept.view) ?? DEFAULT_LOOK.view,
      signs: typeof kept.signs === "boolean" ? kept.signs : DEFAULT_LOOK.signs,
      traffic: typeof kept.traffic === "boolean" ? kept.traffic : DEFAULT_LOOK.traffic,
    };
  } catch {
    return DEFAULT_LOOK;
  }
}

export function saveLook(look: MapLook) {
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    // Only for next time.
  }
}
