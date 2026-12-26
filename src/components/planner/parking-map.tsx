"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { CATEGORY_COLOR, type LatLng, type MapPlace, type Via } from "@/lib/road-places";
import { useAuthStore } from "@/store/auth";

/** Free OpenStreetMap tiles; another provider's style goes in the env variable. */
const STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";

export interface MapStop {
  id: string;
  /** One letter in the marker. */
  letter: string;
  label: string;
  color: string;
  at: LatLng;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL;
/** Ours, not TomTom's: the server adds the key, so it needs the login. */
const SATELLITE_URL = `${API_URL}/road-places/satellite/{z}/{x}/{y}`;

const points = (places: MapPlace[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: places.map((p) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [p.lng, p.lat] },
    properties: { id: p.id, confirmed: p.confirmed, color: CATEGORY_COLOR[p.category] },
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

/** A point the route was pulled through: big enough to take, small on the map. */
function viaDot(): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "size-5 cursor-grab rounded-full border-4 border-blue-700 bg-white shadow";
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
  focus,
  onSelect,
  onPlace,
  onPullRoute,
  onMoveVia,
  onRemoveVia,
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
  /** Fly close to a point; a new object = fly again. */
  focus: { at: LatLng } | null;
  onSelect: (id: string) => void;
  onPlace: (at: LatLng) => void;
  /** The line was taken at `grab` and dropped at `at`. */
  onPullRoute: (grab: LatLng, at: LatLng) => void;
  onMoveVia: (id: string, at: LatLng) => void;
  onRemoveVia: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const handlers = useRef({ placing, onSelect, onPlace, onPullRoute, onMoveVia, onRemoveVia });
  const lineNow = useRef(line);
  useEffect(() => {
    handlers.current = { placing, onSelect, onPlace, onPullRoute, onMoveVia, onRemoveVia };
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
      attributionControl: { compact: false },
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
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
      m.addSource("route", { type: "geojson", data: lineOf([]) });
      m.addSource("places", { type: "geojson", data: points([]) });
      // White edge: a blue line is lost on a satellite picture.
      m.addLayer({
        id: "route-edge",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.85 },
      });
      m.addLayer({
        id: "route",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#1d4ed8", "line-width": 4 },
      });
      m.addLayer({
        id: "places",
        type: "circle",
        source: "places",
        // Confirmed places are bigger and on top of the rest.
        layout: { "circle-sort-key": ["case", ["get", "confirmed"], 1, 0] },
        paint: {
          "circle-color": ["get", "color"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
          "circle-radius": [
            "interpolate", ["linear"], ["zoom"],
            4, ["case", ["get", "confirmed"], 6, 4],
            10, ["case", ["get", "confirmed"], 11, 7],
          ],
        },
      });
      m.addLayer({
        id: "selected",
        type: "circle",
        source: "places",
        filter: ["==", ["get", "id"], ""],
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": 11,
          "circle-stroke-color": "#101828",
          "circle-stroke-width": 3,
        },
      });
      m.addLayer({
        id: "confirmed",
        type: "circle",
        source: "places",
        filter: ["==", ["get", "confirmed"], true],
        paint: {
          "circle-color": "#ffffff",
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 2, 10, 4],
        },
      });
      setMap(m);
    });
    m.on("click", (e) => {
      const h = handlers.current;
      if (h.placing) return h.onPlace([e.lngLat.lat, e.lngLat.lng]);
      if (!m.getLayer("places")) return;
      // A finger is wider than a dot: take the closest one around the tap.
      const r = 12;
      const hits = m.queryRenderedFeatures(
        [
          [e.point.x - r, e.point.y - r],
          [e.point.x + r, e.point.y + r],
        ],
        { layers: ["places"] },
      );
      let best: { id: string; d: number } | null = null;
      for (const f of hits) {
        if (f.geometry.type !== "Point") continue;
        const at = m.project(f.geometry.coordinates as [number, number]);
        const d = Math.hypot(at.x - e.point.x, at.y - e.point.y);
        if (!best || d < best.d) best = { id: String(f.properties.id), d };
      }
      if (best) h.onSelect(best.id);
    });

    // Pull the route: take the line, drop it where the road should go.
    const near = (p: maplibregl.Point, layer: string, r: number) =>
      !!m.getLayer(layer) &&
      m.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: [layer] }).length > 0;
    const onRoute = (p: maplibregl.Point) =>
      !handlers.current.placing && !near(p, "places", 4) && near(p, "route", 6);
    let pull: { from: maplibregl.Point; grab: LatLng; ghost: maplibregl.Marker | null } | null = null;

    m.on("mousemove", (e) => {
      if (pull) {
        if (!pull.ghost && e.point.dist(pull.from) < 5) return;
        pull.ghost ??= new maplibregl.Marker({ element: viaDot() }).setLngLat(e.lngLat).addTo(m);
        pull.ghost.setLngLat(e.lngLat);
        return;
      }
      if (handlers.current.placing) return;
      m.getCanvas().style.cursor = near(e.point, "places", 0) ? "pointer" : onRoute(e.point) ? "grab" : "";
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
      m.remove();
    };
  }, []);

  useEffect(() => {
    if (map) setData(map, "places", points(places));
  }, [map, places]);

  useEffect(() => {
    if (!map) return;
    setData(map, "route", lineOf(line));
    map.setPaintProperty("route", "line-dasharray", road ? undefined : [2, 2]);
  }, [map, line, road]);

  // The whole route in view: for a new route, not for each point moved by hand.
  useEffect(() => {
    const now = lineNow.current;
    if (!map || !fitKey) return;
    if (now.length === 1) {
      map.easeTo({ center: [now[0][1], now[0][0]], zoom: 8 });
    } else if (now.length > 1) {
      const b = new maplibregl.LngLatBounds();
      for (const [lat, lng] of now) b.extend([lng, lat]);
      map.fitBounds(b, { padding: 50, maxZoom: 11, duration: 400 });
    }
  }, [map, fitKey]);

  useEffect(() => {
    if (map) map.setLayoutProperty("satellite", "visibility", satellite ? "visible" : "none");
  }, [map, satellite]);

  useEffect(() => {
    if (map && focus) map.flyTo({ center: [focus.at[1], focus.at[0]], zoom: 17, duration: 1200 });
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

  useEffect(() => {
    if (!map) return;
    const markers = stops.map((s) => {
      const el = document.createElement("div");
      el.className =
        "flex size-6 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white shadow";
      el.style.backgroundColor = s.color;
      el.style.pointerEvents = "none";
      el.textContent = s.letter;
      el.title = s.label;
      return new maplibregl.Marker({ element: el }).setLngLat([s.at[1], s.at[0]]).addTo(map);
    });
    return () => markers.forEach((x) => x.remove());
  }, [map, stops]);

  useEffect(() => {
    if (!map) return;
    map.setFilter("selected", ["==", ["get", "id"], selectedId ?? ""]);
  }, [map, selectedId]);

  // Picked in the list: bring it into view.
  const selected = places.find((p) => p.id === selectedId);
  const [lat, lng] = [selected?.lat, selected?.lng];
  useEffect(() => {
    if (!map || lat === undefined || lng === undefined) return;
    if (!map.getBounds().contains([lng, lat]) || map.getZoom() < 7) {
      map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 9) });
    }
  }, [map, lat, lng]);

  useEffect(() => {
    if (map) map.getCanvas().style.cursor = placing ? "crosshair" : "";
  }, [map, placing]);

  // Dark text: the map and its © line are light in both themes.
  return <div ref={box} role="region" aria-label={label} className="h-full w-full text-neutral-900" />;
}
