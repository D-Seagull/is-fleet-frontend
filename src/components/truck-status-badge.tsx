"use client";

import { Check, ChevronDown, Square, SquareCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/status-badge";
import { useUpdateTruck, type Truck } from "@/hooks/use-trucks";
import { useUpdateTripStatus, type TripStatus } from "@/hooks/use-trips";
import { useUser } from "@/store/auth";
import { cn } from "@/lib/utils";

/** Truck is marked as under repair (an independent flag on Truck.status). */
export const isRepair = (truck: Pick<Truck, "status">) => truck.status === "REPAIR";

/** Card / row tint while a truck is in repair. Unread (blue) wins the background. */
export const REPAIR_ROW_CLASS =
  "bg-red-50 border-red-500/50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/60";
export const REPAIR_STRIPE_CLASS = "border-l-4 border-l-red-500";

const TRIP_STATUSES: TripStatus[] = [
  "ASSIGNED",
  "ACCEPTED",
  "ON_WAY",
  "ON_SITE",
  "LOADED",
  "DELIVERED",
];
const REPAIR_ROLES = ["MANAGER", "TEAMLEAD", "ADMIN"];

/** «Tools» (Tabler, MIT): the repair mark. */
export function RepairIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M3 21h4l13 -13a1.5 1.5 0 0 0 -4 -4l-13 13v4" />
      <path d="M14.5 5.5l4 4" />
      <path d="M12 8l-5 -5l-4 4l5 5" />
      <path d="M7 8l-1.5 1.5" />
      <path d="M16 12l5 5l-4 4l-5 -5" />
      <path d="M16 17l-1.5 1.5" />
    </svg>
  );
}

/**
 * One status for a truck: its current trip's status, or «Вільна» without a
 * trip. Repair is a separate flag, shown as a tools mark placed absolutely
 * under the badge (the row keeps its height). The menu: the trip's stages
 * (when there is a trip), «Вільна» (no trip) and «Ремонт» (manager and up).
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
  const qc = useQueryClient();
  const user = useUser();
  const updateTruck = useUpdateTruck();
  const updateTrip = useUpdateTripStatus(truck.id);
  const trip = truck.trips?.[0];
  const repair = isRepair(truck);
  const canRepair = REPAIR_ROLES.includes(user?.role ?? "");
  const setRepair = (on: boolean) =>
    updateTruck.mutate({ id: truck.id, data: { status: on ? "REPAIR" : "AVAILABLE" } });
  const setTripStatus = (status: TripStatus) => {
    if (!trip || status === trip.status) return;
    updateTrip.mutate(
      { id: trip.id, status },
      {
        onSettled: () => {
          void qc.invalidateQueries({ queryKey: ["trucks"] });
          void qc.invalidateQueries({ queryKey: ["trucks-my"] });
        },
      },
    );
  };

  const label = trip ? tTrip(trip.status) : tTruck("AVAILABLE");
  const badge = (
    <StatusBadge status={trip?.status ?? "NONE"}>
      {label}
      {editable && <ChevronDown className="h-3 w-3 opacity-70" />}
    </StatusBadge>
  );

  return (
    <span className={cn("relative inline-flex", className)}>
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
          <DropdownMenuContent
            align="end"
            className="min-w-44"
            onClick={(e) => e.stopPropagation()}
          >
            {trip &&
              TRIP_STATUSES.map((s) => (
                <DropdownMenuItem
                  key={s}
                  onSelect={() => setTripStatus(s)}
                  className="justify-between"
                >
                  {tTrip(s)}
                  {s === trip.status && <Check className="h-4 w-4" />}
                </DropdownMenuItem>
              ))}
            {trip && <DropdownMenuSeparator />}
            {!trip && (
              <DropdownMenuItem
                onSelect={() => repair && canRepair && setRepair(false)}
                className="justify-between"
              >
                {tTruck("AVAILABLE")}
                {!repair && <Check className="h-4 w-4" />}
              </DropdownMenuItem>
            )}
            {canRepair && (
              <DropdownMenuItem
                onSelect={() => setRepair(!repair)}
                className="justify-between text-red-600 focus:text-red-700 dark:text-red-400"
              >
                <span className="flex items-center gap-2">
                  <RepairIcon className="h-4 w-4" />
                  {tTruck("REPAIR")}
                </span>
                {repair ? <SquareCheck className="h-4 w-4" /> : <Square className="h-4 w-4" />}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        badge
      )}
      {repair && (
        <span
          title={tTruck("REPAIR")}
          aria-label={tTruck("REPAIR")}
          className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 text-red-600 dark:text-red-400"
        >
          <RepairIcon className="h-4 w-4" />
        </span>
      )}
    </span>
  );
}

/** Sort key for a status column: free → trip progress; repair after the rest. */
const PROGRESS = ["NONE", "ASSIGNED", "ACCEPTED", "ON_WAY", "ON_SITE", "LOADED"];
export function truckStatusRank(truck: Pick<Truck, "status" | "trips">): number {
  const p = PROGRESS.indexOf(truck.trips?.[0]?.status ?? "NONE");
  return (isRepair(truck) ? 10 : 0) + Math.max(p, 0);
}
