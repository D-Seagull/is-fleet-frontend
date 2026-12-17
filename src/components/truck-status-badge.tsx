"use client";

import { Check, Square, SquareCheck } from "lucide-react";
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
import { REPAIR_BADGE_CLASS, STATUS_STRIPE_CLASS } from "@/lib/status-tone";

/** Truck is marked as under repair (an independent flag on Truck.status). */
export const isRepair = (truck: Pick<Truck, "status">) => truck.status === "REPAIR";

/** Whole card / row red: repair on a truck without a trip. */
export const REPAIR_ROW_CLASS =
  "bg-red-50 border-red-500/50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/60";

/**
 * Left stripe of a truck card: its status colour; repair → red (with a trip
 * only the stripe is red, without one the whole card is — REPAIR_ROW_CLASS).
 */
export function truckStripeClass(truck: Pick<Truck, "status" | "trips">): string {
  if (isRepair(truck)) return STATUS_STRIPE_CLASS.REPAIR;
  return STATUS_STRIPE_CLASS[truck.trips?.[0]?.status ?? "NONE"];
}

/** Repair without a trip: the badge says «Ремонт» and the card goes red. */
export const isIdleRepair = (truck: Pick<Truck, "status" | "trips">) =>
  isRepair(truck) && !truck.trips?.[0];

const TRIP_STATUSES: TripStatus[] = [
  "ASSIGNED",
  "ACCEPTED",
  "ON_WAY",
  "ON_SITE",
  "LOADED",
  "DELIVERED",
];
const REPAIR_ROLES = ["MANAGER", "TEAMLEAD", "ADMIN"];

/** Crossed screwdriver + wrench («tools», Material Design Icons, Apache-2.0). */
export function RepairIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M21.71 20.29L20.29 21.71A1 1 0 0 1 18.88 21.71L7 9.85A3.81 3.81 0 0 1 6 10A4 4 0 0 1 2.22 4.7L4.76 7.24L5.29 6.71L6.71 5.29L7.24 4.76L4.7 2.22A4 4 0 0 1 10 6A3.81 3.81 0 0 1 9.85 7L21.71 18.88A1 1 0 0 1 21.71 20.29M2.29 18.88A1 1 0 0 0 2.29 20.29L3.71 21.71A1 1 0 0 0 5.12 21.71L10.59 16.25L7.76 13.42M20 2L16 4V6L13.83 8.17L15.83 10.17L18 8H20L22 4Z" />
    </svg>
  );
}

/**
 * One status for a truck: its current trip's status, or «Вільна» without a
 * trip («Ремонт» when it's in repair). Repair is a separate flag; its tools
 * mark sits next to the plate (RepairMark). The menu: the trip's stages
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

  // Repair without a trip → the badge itself says «Ремонт».
  const label = trip ? tTrip(trip.status) : repair ? tTruck("REPAIR") : tTruck("AVAILABLE");
  const badge = (
    <StatusBadge
      status={trip?.status ?? "NONE"}
      className={!trip && repair ? REPAIR_BADGE_CLASS : undefined}
    >
      {label}
    </StatusBadge>
  );

  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {editable ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* span, not <button>: rows around it are buttons / links */}
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className="cursor-pointer rounded-full outline-none hover:opacity-80"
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
    </span>
  );
}

/** Tools mark next to the plate while the truck is in repair. */
export function RepairMark({ className }: { className?: string }) {
  const tTruck = useTranslations("common.truckStatus");
  return (
    <span
      title={tTruck("REPAIR")}
      aria-label={tTruck("REPAIR")}
      className={cn("inline-flex shrink-0 text-red-600 dark:text-red-500", className)}
    >
      <RepairIcon className="h-4 w-4" />
    </span>
  );
}

/** Sort key for a status column: free → trip progress; repair after the rest. */
const PROGRESS = ["NONE", "ASSIGNED", "ACCEPTED", "ON_WAY", "ON_SITE", "LOADED"];
export function truckStatusRank(truck: Pick<Truck, "status" | "trips">): number {
  const p = PROGRESS.indexOf(truck.trips?.[0]?.status ?? "NONE");
  return (isRepair(truck) ? 10 : 0) + Math.max(p, 0);
}
