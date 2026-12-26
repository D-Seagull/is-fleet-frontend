import type { TripStatus } from "@/hooks/use-trips";

/**
 * What people see and pick as a trip's status. The server keeps one ON_SITE
 * plus `atUnloading` (a new enum value would break apps already installed),
 * so "at loading" and "at unloading" are two stages of that one status.
 * Labels: tripStatus.<stage>; ON_SITE alone reads "at loading".
 */
export type TripStage = TripStatus | "ON_SITE_UNLOADING";

/** Every stage in the order of the way — menus and sorting. */
export const TRIP_STAGES: TripStage[] = [
  "ASSIGNED",
  "ACCEPTED",
  "ON_WAY",
  "ON_SITE",
  "LOADED",
  "ON_SITE_UNLOADING",
  "DELIVERED",
];

export function tripStage(trip: {
  status: TripStatus;
  atUnloading?: boolean;
}): TripStage {
  return trip.status === "ON_SITE" && trip.atUnloading
    ? "ON_SITE_UNLOADING"
    : trip.status;
}

/** A picked stage → the fields the API takes. */
export function stageFields(stage: TripStage): {
  status: TripStatus;
  atUnloading: boolean;
} {
  return stage === "ON_SITE_UNLOADING"
    ? { status: "ON_SITE", atUnloading: true }
    : { status: stage, atUnloading: false };
}
