"use client";

import { useEffect, useRef, useState } from "react";
import { applyLook, leaveMap, takeMap, type KeptMap, type Ticket } from "@/components/planner/kept-map";
import type { MapLook } from "@/lib/map-look";

/** The bare map while the route is still on its way; the full one takes it over. */
export default function IdleMap({ look, ticket }: { look: MapLook; ticket: Ticket }) {
  const box = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState<KeptMap | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const k = takeMap(box.current);
    let here = true;
    void k.ready.then(() => {
      if (here) setKept(k);
    });
    return () => {
      here = false;
      leaveMap(k);
    };
  }, []);
  useEffect(() => {
    if (kept) applyLook(kept, look, ticket);
  }, [kept, look, ticket]);
  return <div ref={box} aria-hidden="true" className="h-full w-full text-neutral-900" />;
}
