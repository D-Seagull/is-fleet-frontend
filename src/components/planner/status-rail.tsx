"use client";

import { useTranslations } from "next-intl";
import { useTripHistory } from "@/hooks/use-planner";
import { flowSteps, FLOW_STEPS, type FlowStep } from "@/lib/planner";
import { cn } from "@/lib/utils";

/** Dot colour per step — the hues of the matching status badges. */
const DOT: Record<FlowStep, string> = {
  ASSIGNED: "bg-blue-500",
  ACCEPTED: "bg-green-500",
  TO_LOADING: "bg-yellow-500",
  AT_LOADING: "bg-orange-500",
  LOADED: "bg-purple-500",
  TO_UNLOADING: "bg-yellow-500",
  AT_UNLOADING: "bg-orange-500",
  DELIVERED: "bg-cyan-500",
};

/** "11:21" today, "19.12" another day; the full date goes to the tooltip. */
function short(iso: string): string {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { day: "2-digit", month: "2-digit" });
}

/**
 * The order's way down the side of the panel: fixed steps from assignment to
 * delivery, the passed ones in colour with when they were reached, the
 * current one marked, the rest grey.
 */
export function StatusRail({ tripId }: { tripId: string }) {
  const t = useTranslations("planner");
  const { data } = useTripHistory(tripId);
  const steps = data
    ? flowSteps(data)
    : FLOW_STEPS.map((step) => ({ step, state: "ahead" as const, at: null }));

  return (
    <ol
      aria-label={t("statusHistory")}
      className="flex w-[156px] shrink-0 flex-col overflow-y-auto border-r bg-muted/40 px-3 py-5"
    >
      {steps.map((s, i) => (
        <li
          key={s.step}
          aria-current={s.state === "current" ? "step" : undefined}
          title={s.at ? new Date(s.at).toLocaleString() : undefined}
          className="relative flex min-h-14 max-h-24 flex-1 gap-2.5"
        >
          {/* the line down to the next step */}
          {i < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={cn(
                "absolute top-3.5 bottom-0 left-[5px] w-0.5",
                steps[i + 1].state === "ahead" ? "border-l-2 border-dashed border-border" : "bg-border",
              )}
            />
          )}
          <span
            aria-hidden="true"
            className={cn(
              "relative z-10 mt-[3px] h-3 w-3 shrink-0 rounded-full",
              s.state === "ahead" ? "border-2 border-border bg-background" : DOT[s.step],
              s.state === "current" && "ring-4 ring-primary/20",
            )}
          />
          <span className="flex min-w-0 flex-col pb-2">
            <span
              className={cn(
                "text-xs leading-tight",
                s.state === "current" && "font-semibold",
                s.state === "ahead" && "text-muted-foreground",
              )}
            >
              {t(`flow.${s.step}`)}
            </span>
            {s.at && <span className="text-[11px] text-muted-foreground tabular-nums">{short(s.at)}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}
