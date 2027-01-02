"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap } from "maplibre-gl";
import { createRoot } from "react-dom/client";
import { RouteMark, type MapMark } from "@/components/planner/calendar-parts";
import {
  applyLook,
  lineOf,
  points,
  setData,
  takeMap,
  viaDot,
  type KeptMap,
  type MapHandlers,
  type Ticket,
} from "@/components/planner/kept-map";
import { drawSign, SIGN } from "@/components/planner/place-icon";
import type { MapLook } from "@/lib/map-look";
import type { Category, LatLng, Via } from "@/lib/road-places";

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
  empty,
  stops,
  places,
  selectedId,
  placing,
  label,
  look,
  ticket,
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
  /** The part of the road without a load, in another colour. */
  empty?: LatLng[];
  stops: MapStop[];
  selectedId: string | null;
  label: string;
  /** Only HERE's map has looks. */
  look: MapLook;
  ticket: Ticket;
  /** Points the route was pulled through by hand. */
  vias: Via[];
  viaTitle: string;
  /** The view goes back to the whole route when this changes. */
  fitKey: string;
  /** The line is about to change: the view waits for it. */
  routing: boolean;
  /** Fly close to a point; a new object = fly again. */
  focus: { at: LatLng; zoom?: number } | null;
  /** The list covers the right side, as the route card always does the left. */
  listOpen: boolean;
  /** Measuring: a tap puts the next point; null = the ruler is off. */
  ruler: { points: LatLng[]; line: LatLng[]; road: boolean } | null;
} & Omit<MapHandlers, "measuring">) {
  const box = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState<KeptMap | null>(null);
  const map: MapLibreMap | null = kept?.map ?? null;
  const handlers = useRef<MapHandlers | null>(null);
  const lineNow = useRef(line);
  const fitted = useRef<{ map: MapLibreMap; key: string } | null>(null);
  useEffect(() => {
    handlers.current = { placing, measuring: !!ruler, onRulerAdd, onRulerMove, onRulerRemove, onSelect, onPlace, onPullRoute, onMoveVia, onRemoveVia, onMenu, places };
    lineNow.current = line;
  });

  useEffect(() => {
    if (!box.current) return;
    const giveBack = takeMap(box.current, setKept, handlers);
    return () => {
      setKept(null);
      giveBack();
    };
  }, []);

  useEffect(() => {
    if (map) setData(map, "places", points(places));
  }, [map, places]);

  useEffect(() => {
    if (!map) return;
    setData(map, "route", lineOf(line, empty));
    map.setPaintProperty("route", "line-dasharray", road ? undefined : [2, 2]);
  }, [map, line, empty, road]);

  // The whole route in view: for a new route, not for each point moved by hand.
  useEffect(() => {
    const now = lineNow.current;
    if (!map || !fitKey || routing) return;
    if (fitted.current?.map === map && fitted.current.key === fitKey) return;
    // The first time at once: a flight loads the pictures of the whole way.
    const duration = fitted.current?.map === map ? 500 : 0;
    fitted.current = { map, key: fitKey };
    if (now.length === 1) {
      map.easeTo({ center: [now[0][1], now[0][0]], zoom: 8.5, duration });
    } else if (now.length > 1) {
      const b = new maplibregl.LngLatBounds();
      for (const [lat, lng] of now) b.extend([lng, lat]);
      map.fitBounds(b, { padding: padding(map, listOpen), maxZoom: 11, duration });
    }
  }, [map, fitKey, routing, listOpen]);

  useEffect(() => {
    if (kept) applyLook(kept, look, ticket);
  }, [kept, look, ticket]);

  const flown = useRef<typeof focus>(null);
  useEffect(() => {
    // Not again when another screen gives the map back.
    if (!map || !focus || flown.current === focus) return;
    flown.current = focus;
    const to = { center: [focus.at[1], focus.at[0]] as [number, number], zoom: focus.zoom ?? 17 };
    // Far away at once: nobody pays or waits for the pictures in between.
    if (map.getBounds().contains(to.center) && Math.abs(map.getZoom() - to.zoom) < 4) map.easeTo({ ...to, duration: 600 });
    else map.jumpTo(to);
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
        handlers.current?.onMoveVia(v.id, [at.lat, at.lng]);
      });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!moved) handlers.current?.onRemoveVia(v.id);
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
        handlers.current?.onRulerMove(i, [to.lat, to.lng]);
      });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!moved) handlers.current?.onRulerRemove(i);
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
      map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 9), duration: 500 });
    }
  }, [map, lat, lng]);

  useEffect(() => {
    if (map) map.getCanvas().style.cursor = placing || measuring ? "crosshair" : "";
  }, [map, placing, measuring]);

  // Dark text: the map and its © line are light in both themes.
  return <div ref={box} role="region" aria-label={label} className="h-full w-full text-neutral-900" />;
}
