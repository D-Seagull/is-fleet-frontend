"use client";

import { useTranslations } from "next-intl";
import { useTripHistory } from "@/hooks/use-planner";
import { flowSteps, FLOW_STEPS, type FlowStep } from "@/lib/planner";
import { cn } from "@/lib/utils";
import { FlowIcon } from "@/components/planner/flow-icons";

/** Circle colour per step (`--c`, also the colour of the cut-outs). */
const TONE: Record<FlowStep, string> = {
  ASSIGNED: "[--c:var(--color-blue-500)]",
  ACCEPTED: "[--c:var(--color-green-600)]",
  TO_LOADING: "[--c:var(--color-amber-600)]",
  AT_LOADING: "[--c:var(--color-orange-600)]",
  LOADED: "[--c:var(--color-violet-500)]",
  TO_UNLOADING: "[--c:var(--color-amber-600)]",
  AT_UNLOADING: "[--c:var(--color-orange-600)]",
  DELIVERED: "[--c:var(--color-teal-600)]",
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
      className="flex w-[60px] shrink-0 flex-col items-center overflow-y-auto border-r bg-muted/40 py-4"
    >
      {steps.map((s, i) => {
        const label = t(`flow.${s.step}`);
        return (
          <li
            key={s.step}
            aria-current={s.state === "current" ? "step" : undefined}
            title={s.at ? `${label} · ${new Date(s.at).toLocaleString()}` : label}
            className="relative flex max-h-[68px] min-h-12 flex-1 flex-col items-center"
          >
            {/* the line down to the next step */}
            {i < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-9 bottom-0.5 left-1/2 -ml-px w-0.5",
                  steps[i + 1].state === "ahead" ? "border-l-2 border-dashed border-border" : "bg-border",
                )}
              />
            )}
            <span
              className={cn(
                "relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                s.state === "ahead"
                  ? "border-[1.5px] border-muted-foreground/40 bg-background text-muted-foreground/70 [--c:var(--background)]"
                  : cn(TONE[s.step], "bg-[var(--c)] text-white"),
                s.state === "current" && "ring-4 ring-primary/20",
              )}
            >
              <FlowIcon step={s.step} className="h-[22px] w-[22px]" />
              <span className="sr-only">{label}</span>
            </span>
            {s.at && (
              <span
                className={cn(
                  "mt-0.5 text-[11px] tabular-nums",
                  s.state === "current" ? "font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                {short(s.at)}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
