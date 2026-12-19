import type { StopType } from "@/hooks/use-trips";

/**
 * How each kind of trip stop looks on the web — one place for the trip form,
 * the trip card and the planner. Same colours as the driver and manager apps.
 * A type a newer server sends that this build doesn't know looks like a
 * WAYPOINT instead of breaking.
 */
export const STOP_TYPES: StopType[] = ["LOADING", "UNLOADING", "WAYPOINT", "PARKING", "CROSSING"];

const TEXT: Record<StopType, string> = {
  LOADING: "text-emerald-600",
  UNLOADING: "text-red-500",
  WAYPOINT: "text-amber-600",
  PARKING: "text-indigo-500",
  CROSSING: "text-sky-500",
};

const DOT: Record<StopType, string> = {
  LOADING: "bg-emerald-500",
  UNLOADING: "bg-red-500",
  WAYPOINT: "bg-amber-500",
  PARKING: "bg-indigo-500",
  CROSSING: "bg-sky-500",
};

const known = (type: string): type is StopType => type in TEXT;

/** Text colour class of a stop type. */
export const stopTextClass = (type: string) => (known(type) ? TEXT[type] : TEXT.WAYPOINT);
/** Background colour class (dots, markers). */
export const stopDotClass = (type: string) => (known(type) ? DOT[type] : DOT.WAYPOINT);

/** Stops that carry their own label in `name`: customs, a parking, a ferry. */
export const hasStopName = (type: string) =>
  type === "WAYPOINT" || type === "PARKING" || type === "CROSSING";

/** Quick names offered under the name field, per type (common.waypointPreset.*). */
export const NAME_PRESETS: Partial<Record<StopType, readonly string[]>> = {
  WAYPOINT: ["customs", "fuel"],
  CROSSING: ["ferry", "train", "tunnel"],
};

/**
 * A stop's heading: "Паркінг: Saverne", "Пором", "Кастомс", "Завантаження".
 * `typeLabel` is the translated kind (common.stopType).
 */
export function stopLabel(
  s: { type: string; name?: string | null },
  typeLabel: (type: StopType) => string,
): string {
  const name = s.name?.trim();
  if (s.type === "PARKING") return name ? `${typeLabel("PARKING")}: ${name}` : typeLabel("PARKING");
  if (!known(s.type)) return name || typeLabel("WAYPOINT");
  if (hasStopName(s.type)) return name || typeLabel(s.type);
  return typeLabel(s.type);
}

/** Trip conditions: fixed keys (common.tripCondition.*); the server drops unknown ones. */
export const TRIP_CONDITIONS = ["ADR", "TEMPERATURE", "PALLET_EXCHANGE", "STRAPS"] as const;
export type TripCondition = (typeof TRIP_CONDITIONS)[number];

/** Toggle one condition, keeping keys this build doesn't know (never dropped on save). */
export function toggleCondition(values: readonly string[], key: TripCondition): string[] {
  return values.includes(key) ? values.filter((v) => v !== key) : [...values, key];
}

/** End date to send: only a parking runs overnight, and only a later date means anything. */
export function overnightEndDate(s: {
  type: string;
  windowDate?: string | null;
  windowEndDate?: string | null;
}): string | undefined {
  return s.type === "PARKING" && s.windowEndDate && s.windowDate && s.windowEndDate > s.windowDate
    ? s.windowEndDate
    : undefined;
}

export const knownConditions = (values: readonly string[] | null | undefined): TripCondition[] =>
  TRIP_CONDITIONS.filter((c) => (values ?? []).includes(c));
