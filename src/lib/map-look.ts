/** HERE's looks of the map, as the server names them; "osm" = the free map. */
export const MAP_VIEWS = ["normal", "truck", "satellite", "terrain", "night", "osm"] as const;
export type MapView = (typeof MAP_VIEWS)[number];

export interface MapLook {
  view: MapView;
  /** Weight, height and other truck signs. */
  signs: boolean;
  /** Jams of this minute. */
  traffic: boolean;
}

export const DEFAULT_LOOK: MapLook = { view: "truck", signs: true, traffic: false };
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
