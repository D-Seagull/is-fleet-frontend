"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { fullName } from "@/lib/format";
import type { Manager } from "@/hooks/use-managers";

/**
 * Teamlead only: while a card is dragged, the managers it can be handed to
 * lie over the page's toolbar, so the board below doesn't move. Drop targets
 * are read from `data-board-manager` (see the planner page).
 */
export function ManagerStrip({
  managers,
  currentManagerId,
  overId,
}: {
  managers: Manager[];
  /** Who has the dragged truck now: shown, but not a target. */
  currentManagerId?: string | null;
  overId: string | null;
}) {
  const t = useTranslations("planner.handover");
  return (
    <div
      data-board-strip
      className="absolute inset-x-0 top-0 z-50 flex max-h-40 min-h-full flex-wrap content-center items-center gap-2 overflow-y-auto border-b bg-background px-4 py-2 shadow-md"
    >
      <span className="text-sm text-muted-foreground">{t("label")}</span>
      {managers.map((m) => {
        const current = m.id === currentManagerId;
        return (
          <span
            key={m.id}
            data-board-manager={current ? undefined : m.id}
            className={cn(
              "rounded-lg border-2 border-dashed px-3 py-1.5 text-sm font-medium",
              current && "border-solid opacity-40",
              overId === m.id && "border-solid border-primary bg-primary/10 text-primary",
            )}
          >
            {fullName(m)}
          </span>
        );
      })}
    </div>
  );
}
