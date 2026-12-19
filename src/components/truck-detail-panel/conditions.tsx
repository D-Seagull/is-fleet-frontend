"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { TRIP_CONDITIONS, knownConditions, toggleCondition } from "@/lib/stop-types";

/** Toggle chips for the trip's conditions (ADR, temperature …) in a form. */
export function ConditionsPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const t = useTranslations("common.tripCondition");
  const tForm = useTranslations("truckPanel.newTrip");
  return (
    <div className="flex flex-col gap-2">
      <Label>{tForm("conditionsLabel")}</Label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={tForm("conditionsLabel")}>
        {TRIP_CONDITIONS.map((k) => {
          const on = value.includes(k);
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(toggleCondition(value, k))}
              className={cn(
                "rounded-md border px-2.5 py-1 text-xs transition-colors",
                on
                  ? "border-primary bg-primary/10 font-semibold text-primary"
                  : "hover:bg-accent",
              )}
            >
              {t(k)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The trip's conditions as read-only chips; nothing when there are none. */
export function ConditionChips({ conditions }: { conditions?: string[] }) {
  const t = useTranslations("common.tripCondition");
  const known = knownConditions(conditions);
  if (known.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {known.map((k) => (
        <span key={k} className="rounded-md border bg-muted px-2 py-0.5 text-[11px] font-semibold">
          {t(k)}
        </span>
      ))}
    </div>
  );
}
