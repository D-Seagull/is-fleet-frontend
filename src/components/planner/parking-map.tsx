"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, { type ExpressionSpecification, type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { createRoot } from "react-dom/client";
import { RouteMark, type MapMark } from "@/components/planner/calendar-parts";
import { drawSign, SIGN } from "@/components/planner/place-icon";
import { CATEGORIES, type Category, type LatLng, type MapPlace, type Via } from "@/lib/road-places";
import { useAuthStore } from "@/store/auth";

/** Free OpenStreetMap tiles; another provider's style goes in the env variable. */
const CUSTOM_STYLE = process.env.NEXT_PUBLIC_MAP_STYLE_URL;
const STYLE_URL = CUSTOM_STYLE || "https://tiles.openfreemap.org/styles/liberty";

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

const ROUTE_LAYERS = { "route-edge": "#ffffff", route: "#1a63f5" };
const DRAW_MS = 1100;

/** The route drawn up to this share of its length. */
function drawRoute(m: MapLibreMap, share: number) {
  for (const [layer, color] of Object.entries(ROUTE_LAYERS)) {
    m.setPaintProperty(
      layer,
      "line-gradient",
      share >= 1 ? undefined : ["step", ["line-progress"], color, share, "rgba(0,0,0,0)"],
    );
  }
}

const lessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Room for the cards over the map, so that the route isn't under them. */
const PANEL_PX = 340;
const padding = (m: MapLibreMap, listOpen: boolean) => {
  const width = m.getContainer().clientWidth;
  // The same widths at which the cards go to the sides (@2xl, @5xl).
  const side = width >= 672;
  return {
    top: 90,
    bottom: 50,
    left: side ? PANEL_PX + 40 : 50,
    right: listOpen && width >= 1024 ? PANEL_PX + 20 : 60,
  };
};

export interface MapStop {
  id: string;
  mark: MapMark;
  label: string;
  at: LatLng;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL;
/** Ours, not TomTom's: the server adds the key, so it needs the login. */
const SATELLITE_URL = `${API_URL}/road-places/satellite/{z}/{x}/{y}`;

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
  c.roundRect(1, 1, 26, 26, 9);
  c.fillStyle = "#ffffff";
  c.fill();
  c.beginPath();
  c.roundRect(3, 3, 22, 22, 7);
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

const points = (places: MapPlace[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: places.map((p) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [p.lng, p.lat] },
    properties: { id: p.id, confirmed: p.confirmed, icon: iconId(p.category, p.confirmed) },
  })),
});

const lineOf = (line: LatLng[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features:
    line.length > 1
      ? [
          {
            type: "Feature",
            geometry: { type: "LineString", coordinates: line.map(([lat, lng]) => [lng, lat]) },
            properties: {},
          },
        ]
      : [],
});

const setData = (map: MapLibreMap, id: string, data: GeoJSON.FeatureCollection) =>
  (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);

/** The chosen parking: the same sign, bigger, drops onto the map. */
function selectedPin(category: Category, confirmed: boolean): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "pointer-events-none";
  const sign = drawSign(category, confirmed, 4);
  sign.className =
    "origin-bottom animate-in fade-in slide-in-from-top-6 zoom-in-75 duration-300 motion-reduce:animate-none";
  sign.style.width = `${SIGN.width * 1.5}px`;
  sign.style.height = `${SIGN.height * 1.5}px`;
  el.append(sign);
  return el;
}

/** A point the route was pulled through: big enough to take, small on the map. */
function viaDot(): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "size-5 cursor-grab rounded-full border-4 border-blue-700 bg-white shadow";
  return el;
}

/** A numbered point of the ruler. */
function rulerDot(n: number): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className =
    "flex size-6 cursor-grab items-center justify-center rounded-full border-2 border-white bg-fuchsia-700 text-xs font-semibold text-white shadow-md";
  el.textContent = String(n);
  return el;
}

/**
 * The map itself: route line, stops, places by colour. Loaded only when the
 * dialog opens (`next/dynamic`), the library is heavy.
 */
export default function ParkingMap({
  line,
  road,
  stops,
  places,
  selectedId,
  placing,
  label,
  satellite,
  vias,
  viaTitle,
  fitKey,
  routing,
  focus,
  listOpen,
  ruler,
  onRulerAdd,
  onRulerMove,
  onRulerRemove,
  onSelect,
  onPlace,
  onPullRoute,
  onMoveVia,
  onRemoveVia,
  onMenu,
}: {
  line: LatLng[];
  /** The real road, not a straight line between the stops. */
  road: boolean;
  stops: MapStop[];
  places: MapPlace[];
  selectedId: string | null;
  /** The next tap sets a stop's position instead of picking a place. */
  placing: boolean;
  label: string;
  satellite: boolean;
  /** Points the route was pulled through by hand. */
  vias: Via[];
  viaTitle: string;
  /** The view goes back to the whole route when this changes. */
  fitKey: string;
  /** The line is about to change: the view waits for it. */
  routing: boolean;
  /** Fly close to a point; a new object = fly again. */
  focus: { at: LatLng } | null;
  /** The list covers the right side, as the route card always does the left. */
  listOpen: boolean;
  /** Measuring: a tap puts the next point; null = the ruler is off. */
  ruler: { points: LatLng[]; line: LatLng[]; road: boolean } | null;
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
}) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const handlers = useRef({ placing, measuring: !!ruler, onRulerAdd, onRulerMove, onRulerRemove, onSelect, onPlace, onPullRoute, onMoveVia, onRemoveVia, onMenu, places });
  const lineNow = useRef(line);
  const drawn = useRef<{ map: MapLibreMap; key: string } | null>(null);
  const fitted = useRef<{ map: MapLibreMap; key: string } | null>(null);
  useEffect(() => {
    handlers.current = { placing, measuring: !!ruler, onRulerAdd, onRulerMove, onRulerRemove, onSelect, onPlace, onPullRoute, onMoveVia, onRemoveVia, onMenu, places };
    lineNow.current = line;
  });

  useEffect(() => {
    if (!box.current) return;
    const m = new maplibregl.Map({
      container: box.current,
      style: STYLE_URL,
      center: [12, 50.5],
      zoom: 4,
      maxZoom: 20,
      transformRequest: (url) => {
        const token = useAuthStore.getState().token;
        return API_URL && token && url.startsWith(`${API_URL}/`)
          ? { url, headers: { Authorization: `Bearer ${token}` } }
          : { url };
      },
      dragRotate: false,
      pitchWithRotate: false,
      fadeDuration: 200,
      attributionControl: { compact: false },
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    if (!CUSTOM_STYLE) m.on("style.load", () => restyle(m));
    m.on("load", () => {
      // Under the names of towns and roads, over everything else.
      m.addSource("satellite", {
        type: "raster",
        tiles: [SATELLITE_URL],
        tileSize: 256,
        maxzoom: 19,
        attribution: "© TomTom",
      });
      m.addLayer(
        { id: "satellite", type: "raster", source: "satellite", layout: { visibility: "none" } },
        m.getStyle().layers.find((l) => l.type === "symbol")?.id,
      );
      m.addSource("route", { type: "geojson", data: lineOf([]), lineMetrics: true, attribution: "© TomTom" });
      // From afar near places are one plate with their number.
      addIcons(m);
      m.addSource("places", {
        type: "geojson",
        data: points([]),
        cluster: true,
        clusterMaxZoom: 8,
        clusterRadius: 34,
      });
      // White edge: a blue line is lost on a satellite picture.
      m.addLayer({
        id: "route-edge",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ROUTE_LAYERS["route-edge"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 7, 12, 12],
        },
      });
      m.addLayer({
        id: "route",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ROUTE_LAYERS.route,
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 4, 12, 8],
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
      const font = m
        .getStyle()
        .layers.map((l) => (l.type === "symbol" ? l.layout?.["text-font"] : undefined))
        .findLast(Array.isArray);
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
          ...(font && { "text-font": font as string[] }),
        },
        paint: { "text-color": "#ffffff" },
      });
      setMap(m);
    });
    // The sign itself stands higher than its place. From our data: the map
    // rounds the points it draws.
    const placeUnder = (p: maplibregl.Point) => {
      const id = m.getLayer("places") && m.queryRenderedFeatures(p, { layers: ["places"] })[0]?.properties.id;
      return id ? handlers.current.places.find((x) => x.id === id) : undefined;
    };
    m.on("click", (e) => {
      const h = handlers.current;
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
      handlers.current.onMenu([lat, lng], e.point.x, e.point.y);
    });

    // Pull the route: take the line, drop it where the road should go.
    const near = (p: maplibregl.Point, layers: string[], r: number) =>
      !!m.getLayer(layers[0]) &&
      m.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers }).length > 0;
    const PLACES = ["places", "clusters"];
    const onRoute = (p: maplibregl.Point) =>
      !handlers.current.placing && !handlers.current.measuring && !near(p, PLACES, 4) && near(p, ["route"], 6);
    let pull: { from: maplibregl.Point; grab: LatLng; ghost: maplibregl.Marker | null } | null = null;

    m.on("mousemove", (e) => {
      if (pull) {
        if (!pull.ghost && e.point.dist(pull.from) < 5) return;
        pull.ghost ??= new maplibregl.Marker({ element: viaDot() }).setLngLat(e.lngLat).addTo(m);
        pull.ghost.setLngLat(e.lngLat);
        return;
      }
      if (handlers.current.placing || handlers.current.measuring) return;
      m.getCanvas().style.cursor = near(e.point, PLACES, 0) ? "pointer" : onRoute(e.point) ? "grab" : "";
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
      handlers.current.onPullRoute(grab, [at.lat, at.lng]);
    };
    window.addEventListener("mouseup", drop);

    return () => {
      window.removeEventListener("mouseup", drop);
      setMap(null);
      // A moment later: when React runs the effects again (hot reload, strict
      // mode), those below still hold this map until the state is updated.
      setTimeout(() => m.remove());
    };
  }, []);

  useEffect(() => {
    if (map) setData(map, "places", points(places));
  }, [map, places]);

  useEffect(() => {
    if (!map) return;
    setData(map, "route", lineOf(line));
    map.setPaintProperty("route", "line-dasharray", road ? undefined : [2, 2]);
    // A new route is drawn from its start; a changed one is just there.
    const isNew = drawn.current?.map !== map || drawn.current.key !== fitKey;
    if (!road || !isNew || lessMotion()) return drawRoute(map, 1);
    drawn.current = { map, key: fitKey };
    let frame = 0;
    const from = performance.now();
    const step = (now: number) => {
      const x = Math.min(1, Math.max(0.001, (now - from) / DRAW_MS));
      drawRoute(map, x < 1 ? 1 - (1 - x) ** 3 : 1);
      if (x < 1) frame = requestAnimationFrame(step);
    };
    step(from);
    return () => cancelAnimationFrame(frame);
  }, [map, line, road, fitKey]);

  // The whole route in view: for a new route, not for each point moved by hand.
  useEffect(() => {
    const now = lineNow.current;
    if (!map || !fitKey || routing) return;
    if (fitted.current?.map === map && fitted.current.key === fitKey) return;
    fitted.current = { map, key: fitKey };
    if (now.length === 1) {
      map.easeTo({ center: [now[0][1], now[0][0]], zoom: 8.5, duration: 900 });
    } else if (now.length > 1) {
      const b = new maplibregl.LngLatBounds();
      for (const [lat, lng] of now) b.extend([lng, lat]);
      map.fitBounds(b, { padding: padding(map, listOpen), maxZoom: 11, duration: 900 });
    }
  }, [map, fitKey, routing, listOpen]);

  useEffect(() => {
    if (map) map.setLayoutProperty("satellite", "visibility", satellite ? "visible" : "none");
  }, [map, satellite]);

  useEffect(() => {
    if (map && focus) map.flyTo({ center: [focus.at[1], focus.at[0]], zoom: 17, duration: 1800 });
  }, [map, focus]);

  useEffect(() => {
    if (!map) return;
    const markers = vias.map((v) => {
      const el = viaDot();
      el.title = viaTitle;
      el.setAttribute("aria-label", viaTitle);
      let moved = false;
      const marker = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat([v.at[1], v.at[0]])
        .addTo(map);
      marker.on("dragstart", () => (moved = true));
      marker.on("dragend", () => {
        const at = marker.getLngLat();
        handlers.current.onMoveVia(v.id, [at.lat, at.lng]);
      });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!moved) handlers.current.onRemoveVia(v.id);
        moved = false;
      });
      return marker;
    });
    return () => markers.forEach((x) => x.remove());
  }, [map, vias, viaTitle]);

  const measuring = !!ruler;
  const rulerLine = ruler?.line;
  const rulerRoad = !!ruler?.road;
  useEffect(() => {
    if (!map) return;
    setData(map, "ruler", lineOf(rulerLine ?? []));
    map.setPaintProperty("ruler", "line-dasharray", rulerRoad ? undefined : [2, 2]);
  }, [map, rulerLine, rulerRoad]);

  const rulerPoints = ruler?.points;
  useEffect(() => {
    if (!map || !rulerPoints) return;
    const markers = rulerPoints.map((at, i) => {
      const el = rulerDot(i + 1);
      el.title = viaTitle;
      el.setAttribute("aria-label", `${i + 1}. ${viaTitle}`);
      let moved = false;
      const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([at[1], at[0]]).addTo(map);
      marker.on("dragstart", () => (moved = true));
      marker.on("dragend", () => {
        const to = marker.getLngLat();
        handlers.current.onRulerMove(i, [to.lat, to.lng]);
      });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!moved) handlers.current.onRulerRemove(i);
        moved = false;
      });
      return marker;
    });
    return () => markers.forEach((x) => x.remove());
  }, [map, rulerPoints, viaTitle]);

  useEffect(() => {
    if (!map) return;
    const markers = stops.map((s) => {
      const el = document.createElement("div");
      el.style.pointerEvents = "none";
      el.title = s.label;
      const root = createRoot(el);
      root.render(<RouteMark mark={s.mark} className="size-7 border-2 border-white shadow-md" />);
      const marker = new maplibregl.Marker({ element: el }).setLngLat([s.at[1], s.at[0]]).addTo(map);
      return () => {
        marker.remove();
        // React doesn't let a root go while it is drawing the page itself.
        setTimeout(() => root.unmount());
      };
    });
    return () => markers.forEach((remove) => remove());
  }, [map, stops]);

  // Picked in the list: bring it into view.
  const selected = places.find((p) => p.id === selectedId);
  const [lat, lng] = [selected?.lat, selected?.lng];
  const category = selected?.category;
  const confirmed = !!selected?.confirmed;
  useEffect(() => {
    if (!map || lat === undefined || lng === undefined || !category) return;
    const pin = new maplibregl.Marker({
      element: selectedPin(category, confirmed),
      anchor: "bottom",
      offset: [0, 4],
    })
      .setLngLat([lng, lat])
      .addTo(map);
    return () => void pin.remove();
  }, [map, lat, lng, category, confirmed]);
  useEffect(() => {
    if (!map || lat === undefined || lng === undefined) return;
    if (!map.getBounds().contains([lng, lat]) || map.getZoom() < 7) {
      map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 9), duration: 800 });
    }
  }, [map, lat, lng]);

  useEffect(() => {
    if (map) map.getCanvas().style.cursor = placing || measuring ? "crosshair" : "";
  }, [map, placing, measuring]);

  // Dark text: the map and its © line are light in both themes.
  return <div ref={box} role="region" aria-label={label} className="h-full w-full text-neutral-900" />;
}
