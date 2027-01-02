import type { Map as MapLibreMap } from "maplibre-gl";
import { GOOGLE_KEY } from "@/lib/map-look";

/** The little of Google's library that is used here. */
interface GoogleMap {
  getZoom(): number | undefined;
  moveCamera(camera: { center: { lat: number; lng: number }; zoom: number }): void;
  setMapTypeId(type: string): void;
  addListener(event: "zoom_changed", tell: () => void): unknown;
}
interface TrafficLayer {
  setMap(map: GoogleMap | null): void;
}
interface MapsLibrary {
  Map: new (el: HTMLElement, options: Record<string, unknown>) => GoogleMap;
  TrafficLayer: new () => TrafficLayer;
}
declare global {
  interface Window {
    google?: { maps?: { importLibrary?: (name: "maps") => Promise<MapsLibrary> } };
    gm_authFailure?: () => void;
    __googleMapReady?: () => void;
  }
}

const LOAD_MS = 15_000;
/** Closer than this Google has photos only of some places. */
const MAX_ZOOM = { map: 20, satellite: 19 };
let library: Promise<MapsLibrary> | null = null;
/** The key is refused: Google says so only after the map is made. */
const refused = new Set<() => void>();

/** Loading it costs nothing, only a map made with it does. */
export function loadGoogle(): Promise<MapsLibrary> {
  library ??= new Promise<MapsLibrary>((done, fail) => {
    const timer = setTimeout(() => fail(new Error("no answer")), LOAD_MS);
    window.gm_authFailure = () => refused.forEach((tell) => tell());
    window.__googleMapReady = () => {
      clearTimeout(timer);
      window.google!.maps!.importLibrary!("maps").then(done, fail);
    };
    const script = document.createElement("script");
    const query = new URLSearchParams({
      key: GOOGLE_KEY,
      v: "weekly",
      loading: "async",
      // Town names as on the road signs, not translated.
      language: "en",
      callback: "__googleMapReady",
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${query}`;
    script.onerror = () => fail(new Error("blocked"));
    document.head.append(script);
  }).catch((e: unknown) => {
    library = null;
    throw e;
  });
  return library;
}

/** Development without a key: Google's notice about it lies under our map, out of reach. */
function closeNotice(el: HTMLElement, tries = 40) {
  const button = el.querySelector<HTMLButtonElement>(".dismissButton");
  if (button) button.click();
  else if (tries) setTimeout(closeNotice, 250, el, tries - 1);
}

export interface GoogleUnder {
  show: (look: { satellite: boolean; traffic: boolean } | null) => void;
  /** Google has counted a map. */
  made: () => boolean;
  destroy: () => void;
}

/**
 * Google's map under ours: it only draws the ground and follows the camera,
 * the route, signs and clicks stay with the map above. One is made for the
 * whole life of the map above: Google counts each new one.
 */
export function googleUnder(above: MapLibreMap, box: HTMLElement, onFail: () => void): GoogleUnder {
  const el = document.createElement("div");
  Object.assign(el.style, { position: "absolute", inset: "0", visibility: "hidden" });
  box.prepend(el);
  let map: GoogleMap | null = null;
  let jams: TrafficLayer | null = null;
  let look: Parameters<GoogleUnder["show"]>[0] = null;
  let making = false;
  let gone = false;

  // Google's pictures are 256 px wide, ours 512: the same place is one zoom further.
  const camera = () => {
    const { lat, lng } = above.getCenter();
    return { center: { lat, lng }, zoom: above.getZoom() + 1 };
  };
  const follow = () => {
    if (look) map?.moveCamera(camera());
  };
  // No photo that close here: Google stays further away, and so must we. Only
  // when both have come to rest: on the way its zoom means nothing.
  let resting: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(resting);
    resting = setTimeout(() => {
      if (!map || !look || above.isMoving()) return;
      follow();
      const zoom = map.getZoom();
      if (zoom && above.getZoom() + 1 - zoom > 0.01) above.jumpTo({ zoom: zoom - 1 });
    }, 200);
  };
  const apply = () => {
    above.setMaxZoom(look?.satellite ? MAX_ZOOM.satellite : MAX_ZOOM.map);
    el.style.visibility = look ? "visible" : "hidden";
    if (!look) jams?.setMap(null);
    if (!map || !look) return;
    map.setMapTypeId(look.satellite ? "hybrid" : "roadmap");
    jams?.setMap(look.traffic ? map : null);
    follow();
  };
  const make = async () => {
    if (making || map) return;
    making = true;
    try {
      const lib = await loadGoogle();
      if (gone || !look) return;
      map = new lib.Map(el, {
        ...camera(),
        mapTypeId: look.satellite ? "hybrid" : "roadmap",
        disableDefaultUI: true,
        gestureHandling: "none",
        keyboardShortcuts: false,
        clickableIcons: false,
        isFractionalZoomEnabled: true,
        backgroundColor: "#f3f4f2",
      });
      // It may learn only later that there are no photos.
      map.addListener("zoom_changed", settle);
      jams = new lib.TrafficLayer();
      if (!GOOGLE_KEY) closeNotice(el);
      apply();
    } catch {
      if (!gone) onFail();
    } finally {
      making = false;
    }
  };
  above.on("move", follow);
  above.on("resize", follow);
  above.on("moveend", settle);
  refused.add(onFail);
  return {
    show(next) {
      look = next;
      apply();
      if (look) void make();
    },
    made: () => !!map,
    destroy() {
      gone = true;
      clearTimeout(resting);
      refused.delete(onFail);
      above.off("move", follow);
      above.off("resize", follow);
      above.off("moveend", settle);
      el.remove();
    },
  };
}
