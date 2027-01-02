import maplibregl, {
  type ExpressionSpecification,
  type GeoJSONSource,
  type Map as MapLibreMap,
  type RasterTileSource,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { drawSign } from "@/components/planner/place-icon";
import { googleUnder, type GoogleUnder } from "@/components/planner/google-under";
import { isGoogle, type MapLook } from "@/lib/map-look";
import { CATEGORIES, type Category, type LatLng, type MapPlace } from "@/lib/road-places";

/** Free OpenStreetMap tiles; another provider's style goes in the env variable. */
const CUSTOM_STYLE = process.env.NEXT_PUBLIC_MAP_STYLE_URL;
const STYLE_URL = CUSTOM_STYLE || "https://tiles.openfreemap.org/styles/liberty";
/** For the numbers on groups of parkings. */
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const FONT = ["Noto Sans Bold"];

/** Our colours over the free style: calm land, white roads, yellow motorways. */
const COLORS: [layer: RegExp, color: string | ExpressionSpecification][] = [
  [/^background$/, "#f3f4f2"],
  [/^landuse_residential$/, "#e9ebee"],
  [/^(park|landcover_grass|landuse_pitch|landuse_track|landuse_cemetery)$/, "#d3edd4"],
  [/^landcover_wood$/, "#c4e6c8"],
  [/^landcover_sand$/, "#f6eed3"],
  [/^landuse_(school|hospital)$/, "#eceaf3"],
  [/^(water|waterway_(river|other|tunnel))$/, "#9ad6ef"],
  [/^aeroway_fill$/, "#e3e6ec"],
  [/^(road|bridge|tunnel)_motorway(_link)?_casing$/, "#ecb94f"],
  [/^(road|bridge|tunnel)_motorway(_link)?$/, "#ffd97d"],
  // White, Britain's A1 and A14 were lost on the light land: the motorways
  // there looked torn into pieces.
  [/^(road|bridge|tunnel)_trunk_primary_casing$/, ["match", ["get", "class"], "trunk", "#e6c67c", "#d5dae2"]],
  [/^(road|bridge|tunnel)_trunk_primary$/, ["match", ["get", "class"], "trunk", "#ffebb8", "#ffffff"]],
  [/^(road|bridge|tunnel)_.*casing$/, "#d5dae2"],
  [/^(road|bridge|tunnel)_(link|secondary_tertiary|minor|street|service_track)$/, "#ffffff"],
  [/^building$/, "#e2e4e8"],
];
/** Shops and relief colours only get in the way of the parkings. */
const HIDDEN = /^(natural_earth|poi_r20|poi_r7|park_outline)$/;

function restyle(m: MapLibreMap) {
  for (const { id, type } of m.getStyle().layers) {
    if (HIDDEN.test(id)) m.setLayoutProperty(id, "visibility", "none");
    const color = COLORS.find(([re]) => re.test(id))?.[1];
    if (color && (type === "background" || type === "fill" || type === "line")) {
      m.setPaintProperty(id, `${type}-color`, color);
    }
  }
}

const API_URL = process.env.NEXT_PUBLIC_API_URL;
/** HERE's pictures, through our server, which adds the key. */
const HERE_BASE = "here-base";
const HERE_TRAFFIC = "here-traffic";
/** So many failed pictures in a row = HERE is down. */
const HERE_FAILS = 5;

function hereTiles(layer: string, query: (string | false)[]): string[] {
  return [`${API_URL}/road-places/here/${layer}/{z}/{x}/{y}?${query.filter(Boolean).join("&")}`];
}

const iconId = (category: Category, confirmed: boolean) => `place-${category}${confirmed ? "-confirmed" : ""}`;

/** The signs of places and the plate for a group of them. */
function addIcons(m: MapLibreMap) {
  const px = 3;
  const image = (canvas: HTMLCanvasElement) =>
    canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  for (const c of CATEGORIES) {
    for (const ok of [false, true]) m.addImage(iconId(c, ok), image(drawSign(c, ok, px)), { pixelRatio: px });
  }
  const plate = document.createElement("canvas");
  plate.width = plate.height = 28 * px;
  const c = plate.getContext("2d")!;
  c.scale(px, px);
  c.beginPath();
  c.roundRect(2, 2, 24, 24, 8);
  c.fillStyle = "#334155";
  c.fill();
  // Only the middle stretches with the number, the corners stay round.
  m.addImage("places-group", image(plate), {
    pixelRatio: px,
    stretchX: [[11 * px, 17 * px]],
    stretchY: [[11 * px, 17 * px]],
    content: [7 * px, 6 * px, 21 * px, 22 * px],
  });
}

export const points = (places: MapPlace[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: places.map((p) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [p.lng, p.lat] },
    properties: { id: p.id, confirmed: p.confirmed, icon: iconId(p.category, p.confirmed) },
  })),
});

/** `empty` = the part of it that is driven without a load. */
export const lineOf = (line: LatLng[], empty: LatLng[] = []): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: [line, empty].flatMap((part, i) =>
    part.length > 1
      ? [
          {
            type: "Feature" as const,
            geometry: { type: "LineString" as const, coordinates: part.map(([lat, lng]) => [lng, lat]) },
            properties: { empty: i === 1 },
          },
        ]
      : [],
  ),
});

export const setData = (map: MapLibreMap, id: string, data: GeoJSON.FeatureCollection) =>
  (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);

/** A point the route was pulled through: big enough to take, small on the map. */
export function viaDot(): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "size-5 cursor-grab rounded-full border-4 border-blue-700 bg-white shadow";
  return el;
}

/** What the screen that shows the map now does with it. */
export interface MapHandlers {
  placing: boolean;
  measuring: boolean;
  places: MapPlace[];
  onRulerAdd: (at: LatLng) => void;
  onRulerMove: (index: number, at: LatLng) => void;
  onRulerRemove: (index: number) => void;
  onSelect: (id: string) => void;
  onPlace: (at: LatLng) => void;
  /** The line was taken at `grab` and dropped at `at`. */
  onPullRoute: (grab: LatLng, at: LatLng) => void;
  onMoveVia: (id: string, at: LatLng) => void;
  onRemoveVia: (id: string) => void;
  /** Right click (a long tap on a touch screen); x, y = pixels on the map. */
  onMenu: (at: LatLng, x: number, y: number) => void;
}

/** Whose pictures: a ticket for HERE's, null = the free map, undefined = not known yet. */
export type Ticket = string | null | undefined;

export interface KeptMap {
  map: MapLibreMap;
  box: HTMLDivElement;
  ready: Promise<void>;
  on: { readonly current: MapHandlers | null } | null;
  look: MapLook | null;
  ticket: Ticket;
  /** Made when somebody first looks at it. */
  google: GoogleUnder | null;
  googleDown: boolean;
  /** HERE stopped answering. */
  hereDown: boolean;
  fails: number;
  /** Layers of the free map, once it was needed. */
  free: string[] | null;
  freeLoading: boolean;
}

const show = (m: MapLibreMap, id: string, on: boolean) => {
  if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
};

/** Over a hundred layers: loaded only when somebody is going to see them. */
async function loadFree(k: KeptMap) {
  if (k.free || k.freeLoading) return;
  k.freeLoading = true;
  try {
    const style = (await (await fetch(STYLE_URL)).json()) as StyleSpecification;
    const m = k.map;
    if (style.glyphs) m.setGlyphs(style.glyphs);
    if (typeof style.sprite === "string") m.setSprite(style.sprite);
    for (const [id, source] of Object.entries(style.sources)) m.addSource(id, source);
    const under = m.getLayer(HERE_BASE) ? HERE_BASE : "route";
    for (const layer of style.layers) m.addLayer(layer, under);
    if (CUSTOM_STYLE) {
      const font = style.layers.map((l) => (l.type === "symbol" ? l.layout?.["text-font"] : null)).findLast(Array.isArray);
      if (font) m.setLayoutProperty("clusters", "text-font", font);
    } else restyle(m);
    k.free = style.layers.map((l) => l.id).filter((id) => m.getLayoutProperty(id, "visibility") !== "none");
    applyLook(k);
  } catch {
    // No map at all is still a route and parkings; the next look tries again.
  } finally {
    k.freeLoading = false;
  }
}

/** Shows the chosen look; a layer that isn't shown loads nothing and costs nothing. */
export function applyLook(k: KeptMap, look = k.look, ticket = k.ticket) {
  Object.assign(k, { look, ticket });
  if (!look) return;
  const m = k.map;
  const google = isGoogle(look.view) && !k.googleDown;
  if (google) {
    k.google ??= googleUnder(m, k.box, () => {
      k.googleDown = true;
      applyLook(k);
    });
  }
  k.google?.show(google ? { satellite: look.view === "googleSatellite", traffic: look.traffic } : null);
  // Google lies under this map: nothing may cover it, nor its © line below.
  show(m, "land", !google);
  k.box.classList.toggle("over-google", google);
  if (google) {
    for (const id of [HERE_BASE, HERE_TRAFFIC, ...(k.free ?? [])]) show(m, id, false);
    return;
  }
  if (ticket === undefined) return;
  const here = !!ticket && !k.hereDown;
  const base = here && look.view !== "osm";
  // Google's looks end up here when it doesn't answer.
  const view = isGoogle(look.view) ? (look.view === "google" ? "truck" : "satellite") : look.view;
  if (base) {
    const tiles = hereTiles(view, [`ticket=${ticket}`, "sharp=1", look.signs && "signs=1"]);
    const source = m.getSource<RasterTileSource>(HERE_BASE);
    if (!source) {
      m.addSource(HERE_BASE, {
        type: "raster",
        tiles,
        // Twice the pixels on any screen: between two zooms a picture is
        // stretched, and names and signs of a plain one get blurred.
        tileSize: 256,
        maxzoom: 20,
        attribution: "© HERE",
      });
      const layer = { id: HERE_BASE, type: "raster", source: HERE_BASE, paint: { "raster-fade-duration": 0 } } as const;
      m.addLayer(layer, m.getLayer(HERE_TRAFFIC) ? HERE_TRAFFIC : "route");
    }
    // The same address again would only load it all twice.
    else if (source.tiles[0] !== tiles[0]) source.setTiles(tiles);
  } else void loadFree(k);
  if (here && look.traffic && !m.getSource(HERE_TRAFFIC)) {
    m.addSource(HERE_TRAFFIC, {
      type: "raster",
      tiles: hereTiles("traffic", [`ticket=${ticket}`]),
      tileSize: 512,
      maxzoom: 19,
    });
    m.addLayer({ id: HERE_TRAFFIC, type: "raster", source: HERE_TRAFFIC }, "route");
  }
  for (const id of k.free ?? []) show(m, id, !base);
  show(m, HERE_BASE, base);
  show(m, HERE_TRAFFIC, here && look.traffic);
}

/** Where the map was left: its pictures are already in the browser. */
const CAMERA_KEY = "planner.map.camera";
function lastCamera(): { center: [number, number]; zoom: number } {
  try {
    const [lng, lat, zoom] = JSON.parse(localStorage.getItem(CAMERA_KEY) ?? "") as number[];
    if ([lng, lat, zoom].every(Number.isFinite) && Math.abs(lat) <= 85) return { center: [lng, lat], zoom };
  } catch {
    // The first time here.
  }
  return { center: [12, 50.5], zoom: 4 };
}

function addLayers(m: MapLibreMap) {
  m.addSource("route", { type: "geojson", data: lineOf([]), attribution: "Route © TomTom" });
  // From afar near places are one plate with their number.
  addIcons(m);
  m.addSource("places", {
    type: "geojson",
    data: points([]),
    attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>',
    cluster: true,
    clusterMaxZoom: 8,
    clusterRadius: 34,
  });
  m.addLayer({
    id: "route",
    type: "line",
    source: "route",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["case", ["get", "empty"], "#ea580c", "#1a63f5"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 5, 12, 8],
    },
  });
  m.addSource("ruler", { type: "geojson", data: lineOf([]) });
  m.addLayer({
    id: "ruler-edge",
    type: "line",
    source: "ruler",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#ffffff", "line-width": 8 },
  });
  m.addLayer({
    id: "ruler",
    type: "line",
    source: "ruler",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#a21caf", "line-width": 4 },
  });
  m.addLayer({
    id: "places",
    type: "symbol",
    source: "places",
    filter: ["!", ["has", "point_count"]],
    layout: {
      "icon-image": ["get", "icon"],
      "icon-anchor": "bottom",
      // The picture has a little room for the shadow under the tip.
      "icon-offset": [0, 3],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 4, 0.55, 8, 0.7, 12, 0.95],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      // Confirmed places are on top of the rest.
      "symbol-sort-key": ["case", ["get", "confirmed"], 1, 0],
    },
  });
  m.addLayer({
    id: "clusters",
    type: "symbol",
    source: "places",
    filter: ["has", "point_count"],
    layout: {
      "icon-image": "places-group",
      "icon-text-fit": "both",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "text-field": ["concat", "P ", ["get", "point_count_abbreviated"]],
      "text-size": 12,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
      "text-font": FONT,
    },
    paint: { "text-color": "#ffffff" },
  });
}

/** Clicks, the menu, pulling the route. */
function listen(k: KeptMap) {
  const m = k.map;
  /** null = nobody listens while the map waits for its next use. */
  const on = () => k.on?.current ?? null;
  /** A tap or a drag is not taken by something else. */
  const free = () => {
    const h = on();
    return !!h && !h.placing && !h.measuring;
  };
  // The sign itself stands higher than its place. From our data: the map
  // rounds the points it draws.
  const placeUnder = (p: maplibregl.Point) => {
    const id = m.getLayer("places") && m.queryRenderedFeatures(p, { layers: ["places"] })[0]?.properties.id;
    return id ? on()?.places.find((x) => x.id === id) : undefined;
  };
  m.on("click", (e) => {
    const h = on();
    if (!h) return;
    if (h.placing) return h.onPlace([e.lngLat.lat, e.lngLat.lng]);
    if (h.measuring) {
      const { lat, lng } = placeUnder(e.point) ?? e.lngLat;
      return h.onRulerAdd([lat, lng]);
    }
    if (!m.getLayer("places")) return;
    // A finger is wider than a sign: take the closest one around the tap.
    const r = 8;
    const hits = m.queryRenderedFeatures(
      [
        [e.point.x - r, e.point.y - r],
        [e.point.x + r, e.point.y + r],
      ],
      { layers: ["places", "clusters"] },
    );
    let best: { f: (typeof hits)[number]; at: [number, number]; d: number } | null = null;
    for (const f of hits) {
      if (f.geometry.type !== "Point") continue;
      const at = f.geometry.coordinates as [number, number];
      // A sign stands over its place: measure to the middle of the sign.
      const d = m.project(at).sub(new maplibregl.Point(0, f.properties.cluster ? 0 : 16)).dist(e.point);
      if (!best || d < best.d) best = { f, at, d };
    }
    if (!best) return;
    const { f, at } = best;
    if (!f.properties.cluster) return h.onSelect(String(f.properties.id));
    // Open the circle: close enough for its places to come apart.
    void m
      .getSource<GeoJSONSource>("places")
      ?.getClusterExpansionZoom(f.properties.cluster_id)
      .then((zoom) => m.easeTo({ center: at, zoom: zoom + 0.5, duration: 700 }))
      .catch(() => undefined);
  });

  m.on("contextmenu", (e) => {
    e.preventDefault();
    // On a sign the menu is about its place.
    const { lat, lng } = placeUnder(e.point) ?? e.lngLat;
    on()?.onMenu([lat, lng], e.point.x, e.point.y);
  });

  // Pull the route: take the line, drop it where the road should go.
  const near = (p: maplibregl.Point, layers: string[], r: number) =>
    !!m.getLayer(layers[0]) &&
    m.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers }).length > 0;
  const PLACES = ["places", "clusters"];
  const onRoute = (p: maplibregl.Point) =>
    free() && !near(p, PLACES, 4) && near(p, ["route"], 6);
  let pull: { from: maplibregl.Point; grab: LatLng; ghost: maplibregl.Marker | null } | null = null;

  let pointer = new maplibregl.Point(0, 0);
  let looking: number | undefined;
  m.on("mousemove", (e) => {
    if (pull) {
      if (!pull.ghost && e.point.dist(pull.from) < 5) return;
      pull.ghost ??= new maplibregl.Marker({ element: viaDot() }).setLngLat(e.lngLat).addTo(m);
      pull.ghost.setLngLat(e.lngLat);
      return;
    }
    // Looking under the pointer is slow: once a frame, and not on the move.
    pointer = e.point;
    looking ??= requestAnimationFrame(() => {
      looking = undefined;
      if (pull || m.isMoving() || !free()) return;
      m.getCanvas().style.cursor = near(pointer, PLACES, 0) ? "pointer" : onRoute(pointer) ? "grab" : "";
    });
  });
  m.on("mousedown", (e) => {
    if (e.originalEvent.button !== 0 || !onRoute(e.point)) return;
    e.preventDefault(); // the map itself stays put
    pull = { from: e.point, grab: [e.lngLat.lat, e.lngLat.lng], ghost: null };
    m.getCanvas().style.cursor = "grabbing";
  });
  // On the window: the button may be let go outside the map.
  const drop = () => {
    if (!pull) return;
    const { grab, ghost } = pull;
    pull = null;
    m.getCanvas().style.cursor = "";
    if (!ghost) return;
    const at = ghost.getLngLat();
    ghost.remove();
    on()?.onPullRoute(grab, [at.lat, at.lng]);
  };
  window.addEventListener("mouseup", drop);
}

function createMap(parent: HTMLElement): KeptMap {
  const box = document.createElement("div");
  box.className = "relative h-full w-full";
  parent.append(box);
  const ours = document.createElement("div");
  Object.assign(ours.style, { position: "absolute", inset: "0" });
  box.append(ours);
  const map = new maplibregl.Map({
    container: ours,
    style: {
      version: 8,
      glyphs: GLYPHS,
      sources: {},
      layers: [{ id: "land", type: "background", paint: { "background-color": "#f3f4f2" } }],
    },
    ...lastCamera(),
    maxZoom: 20,
    dragRotate: false,
    pitchWithRotate: false,
    // Fading redraws the whole map again and again: hard on an old computer.
    fadeDuration: 0,
    attributionControl: { compact: false },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
  const k: KeptMap = {
    map,
    box,
    ready: new Promise((done) => {
      map.once("style.load", () => {
        addLayers(map);
        done();
      });
    }),
    on: null,
    look: null,
    ticket: undefined,
    google: null,
    googleDown: false,
    hereDown: false,
    fails: 0,
    free: null,
    freeLoading: false,
  };
  const isHere = (e: object) => "sourceId" in e && e.sourceId === HERE_BASE;
  map.on("sourcedata", (e) => {
    if (isHere(e) && e.tile) k.fails = 0;
  });
  map.on("error", (e) => {
    if (!isHere(e) || ++k.fails < HERE_FAILS || k.hereDown) return;
    k.hereDown = true;
    applyLook(k);
  });
  map.on("moveend", () => {
    const { lng, lat } = map.getCenter();
    try {
      localStorage.setItem(CAMERA_KEY, JSON.stringify([lng, lat, map.getZoom()]));
    } catch {
      // Only for next time.
    }
  });
  listen(k);
  return k;
}

/** A screen that shows the map. */
interface Holder {
  parent: HTMLElement;
  on: KeptMap["on"];
  /** The map is here and ready; null = another screen took it. */
  tell: (k: KeptMap | null) => void;
  /** Where this screen looked when the map was taken from it. */
  camera: { center: maplibregl.LngLat; zoom: number } | null;
}

/**
 * The only map, alive as long as the page is: Google counts each new one.
 * The last screen to ask has it, and gives it back to the one before.
 */
let one: KeptMap | null = null;
const holders: Holder[] = [];

/** An old route would mislead: each screen brings its own. */
const wipe = (k: KeptMap) => {
  for (const id of ["route", "places", "ruler"]) setData(k.map, id, lineOf([]));
};

function giveTo(h: Holder) {
  if (one) {
    h.parent.append(one.box);
    one.map.resize();
  } else one = createMap(h.parent);
  const k = one;
  k.on = h.on;
  // Perhaps it is back.
  k.hereDown = false;
  k.fails = 0;
  if (k.googleDown && !k.google?.made()) {
    // It never loaded, so a new try is no second map.
    k.google?.destroy();
    k.google = null;
    k.googleDown = false;
  }
  if (h.camera) k.map.jumpTo(h.camera);
  void k.ready.then(() => {
    if (holders.at(-1) === h) h.tell(k);
  });
}

/** Puts the map into `parent`. Returns what gives it back. */
export function takeMap(parent: HTMLElement, tell: Holder["tell"], on: KeptMap["on"] = null): () => void {
  const h: Holder = { parent, on, tell, camera: null };
  const before = holders.at(-1);
  if (before && one) {
    one.map.stop();
    before.camera = { center: one.map.getCenter(), zoom: one.map.getZoom() };
    before.tell(null);
    const k = one;
    void k.ready.then(() => wipe(k));
  }
  holders.push(h);
  giveTo(h);
  return () => {
    const had = holders.at(-1) === h;
    holders.splice(holders.indexOf(h), 1);
    if (!had || !one) return;
    const k = one;
    k.map.stop();
    void k.ready.then(() => wipe(k));
    const next = holders.at(-1);
    if (next) return giveTo(next);
    k.on = null;
    k.box.remove();
    // Nobody looks: no jams to keep fresh.
    k.google?.show(null);
  };
}
