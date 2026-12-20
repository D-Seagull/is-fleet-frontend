"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { useTripHistory } from "@/hooks/use-planner";
import { statusSteps, type StatusStep } from "@/lib/planner";
import type { TripStatus } from "@/hooks/use-trips";
import { cn } from "@/lib/utils";

/** Dot colour per status — the same hues as the status badges. */
const DOT: Record<TripStatus, string> = {
  ASSIGNED: "bg-blue-500",
  ACCEPTED: "bg-green-500",
  ON_WAY: "bg-yellow-500",
  ON_SITE: "bg-orange-500",
  LOADED: "bg-purple-500",
  DELIVERED: "bg-cyan-500",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * The trip's way so far, under the panel header: each status it went
 * through with the time and who set it, then the steps still ahead (grey).
 * Scrolls sideways on a long history, starting at the current status.
 */
export function StatusStrip({ tripId }: { tripId: string }) {
  const t = useTranslations("planner");
  const tStatus = useTranslations("common.tripStatus");
  const tRole = useTranslations("common.roles");
  const { data } = useTripHistory(tripId);
  const scroller = useRef<HTMLOListElement>(null);
  const current = useRef<HTMLLIElement>(null);

  useEffect(() => {
    const box = scroller.current;
    const el = current.current;
    if (box && el) box.scrollLeft = el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2;
  }, [data]);

  if (!data) return <div className="h-[58px] border-b" aria-hidden="true" />;
  const { done, ahead } = statusSteps(data);
  const steps: (StatusStep & { state: "done" | "current" | "ahead" })[] = [
    ...done.map((s, i) => ({ ...s, state: i === done.length - 1 ? ("current" as const) : ("done" as const) })),
    ...ahead.map((s) => ({ ...s, state: "ahead" as const })),
  ];

  return (
    <ol
      ref={scroller}
      aria-label={t("statusHistory")}
      // The mouse wheel scrolls the strip sideways.
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
      className="flex overflow-x-auto border-b px-4 py-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,transparent,black_20px,black_calc(100%-20px),transparent)]"
    >
      {steps.map((s, i) => {
        const who = s.actorName
          ? `${s.actorName}${s.actorRole ? ` (${tRole(s.actorRole).toLowerCase()})` : ""}`
          : null;
        return (
          <li
            key={i}
            ref={s.state === "current" ? current : undefined}
            title={who ?? undefined}
            aria-current={s.state === "current" ? "step" : undefined}
            className="relative flex min-w-[78px] flex-1 flex-col items-center text-center"
          >
            {/* the line to the next step */}
            {i < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-[5px] left-1/2 h-0.5 w-full",
                  steps[i + 1].state === "ahead" ? "border-t-2 border-dashed border-border" : "bg-border",
                )}
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                "relative z-10 h-3 w-3 rounded-full",
                s.state === "ahead" ? "border-2 border-border bg-background" : DOT[s.status],
                s.state === "current" && "ring-4 ring-primary/20",
              )}
            />
            <span
              className={cn(
                "mt-1 text-[11px] leading-tight whitespace-nowrap",
                s.state === "current" ? "font-semibold" : s.state === "ahead" ? "text-muted-foreground" : "",
              )}
            >
              {tStatus(s.status)}
            </span>
            {s.at && (
              <span className="text-[10px] leading-tight text-muted-foreground tabular-nums">{when(s.at)}</span>
            )}
            {who && (
              <span className="max-w-[74px] truncate text-[10px] leading-tight text-muted-foreground">
                {s.actorName!.split(" ")[0]}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
