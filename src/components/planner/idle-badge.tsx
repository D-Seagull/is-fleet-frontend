"use client";

import { useTranslations } from "next-intl";
import { Hourglass } from "lucide-react";
import { cn } from "@/lib/utils";
import { idleHours, type BoardTruck } from "@/lib/planner";

/** "Стоїть 6 год" / "Стоїть 3 дн": a truck standing long without a task; nothing otherwise. */
export function IdleBadge({
  truck,
  now,
  iconOnly = false,
  className,
}: {
  truck: BoardTruck;
  /** The board's wall clock. */
  now: string;
  /** Tight rows: an icon, the text on hover. */
  iconOnly?: boolean;
  className?: string;
}) {
  const t = useTranslations("planner");
  const hours = idleHours(truck, now);
  if (hours === null) return null;
  const text = hours >= 48 ? t("idleForDays", { days: Math.floor(hours / 24) }) : t("idleFor", { hours });
  return (
    <span
      title={iconOnly ? text : undefined}
      className={cn(
        "rounded-md bg-amber-500/15 text-[11px] font-medium text-amber-800 dark:text-amber-300",
        iconOnly ? "shrink-0 p-1" : "px-1.5 py-0.5",
        className,
      )}
    >
      {iconOnly ? (
        <>
          <Hourglass className="h-3 w-3" aria-hidden="true" />
          <span className="sr-only">{text}</span>
        </>
      ) : (
        text
      )}
    </span>
  );
}
