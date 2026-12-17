"use client";

import { Hammer, Wrench } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/status-badge";
import { useUpdateTruck, type Truck } from "@/hooks/use-trucks";
import { cn } from "@/lib/utils";

/** Truck is marked as under repair (an independent flag on Truck.status). */
export const isRepair = (truck: Pick<Truck, "status">) => truck.status === "REPAIR";

/**
 * Card / row tint while a truck is in repair — the same red as the repair mark.
 * Unread (blue) wins for the background; repair keeps its left stripe.
 */
export const REPAIR_ROW_CLASS =
  "bg-red-50 border-red-500/50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/60";
export const REPAIR_STRIPE_CLASS = "border-l-4 border-l-red-500";

/** Crossed wrench + hammer: «в ремонті». */
export function RepairMark({ className }: { className?: string }) {
  const t = useTranslations("common.truckStatus");
  return (
    <span
      title={t("REPAIR")}
      aria-label={t("REPAIR")}
      className={cn(
        "relative inline-flex h-5 w-5 shrink-0 items-center justify-center text-red-600 dark:text-red-400",
        className,
      )}
    >
      <Wrench className="absolute h-3.5 w-3.5" />
      <Hammer className="absolute h-3.5 w-3.5 -scale-x-100" />
    </span>
  );
}

/**
 * One status for a truck: its current trip's status, or «Вільна» without a
 * trip. Repair is a separate flag — the badge's menu toggles it, and a
 * wrench + hammer shows under the badge while it's on.
 */
export function TruckStatusBadge({
  truck,
  editable = true,
  className,
}: {
  truck: Pick<Truck, "id" | "status" | "trips">;
  editable?: boolean;
  className?: string;
}) {
  const tTrip = useTranslations("common.tripStatus");
  const tTruck = useTranslations("common.truckStatus");
  const update = useUpdateTruck();
  const trip = truck.trips?.[0];
  const repair = isRepair(truck);

  const badge = (
    <StatusBadge status={trip?.status ?? "NONE"}>
      {trip ? tTrip(trip.status) : tTruck("AVAILABLE")}
    </StatusBadge>
  );

  return (
    <span className={cn("inline-flex flex-col items-end gap-0.5", className)}>
      {editable ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* span, not <button>: rows around it are buttons / links */}
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className="cursor-pointer rounded-full outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {badge}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuCheckboxItem
              checked={repair}
              disabled={update.isPending}
              onCheckedChange={(on) =>
                update.mutate({
                  id: truck.id,
                  data: { status: on ? "REPAIR" : "AVAILABLE" },
                })
              }
            >
              {tTruck("REPAIR")}
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        badge
      )}
      {repair && <RepairMark />}
    </span>
  );
}

/** Sort key for a status column: free → trip progress; repair after the rest. */
const PROGRESS = ["NONE", "ASSIGNED", "ACCEPTED", "ON_WAY", "ON_SITE", "LOADED"];
export function truckStatusRank(truck: Pick<Truck, "status" | "trips">): number {
  const p = PROGRESS.indexOf(truck.trips?.[0]?.status ?? "NONE");
  return (isRepair(truck) ? 10 : 0) + Math.max(p, 0);
}
