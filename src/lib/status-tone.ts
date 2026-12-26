import type { TripStage } from "@/lib/trip-stage";

/**
 * Tones for marks that aren't a trip status (notes as amber chips …). Colours
 * live in globals.css (`--tone-*`).
 */
export type StatusTone = "go" | "load" | "idle" | "warn" | "crit";

export const TONE_CLASS: Record<StatusTone, string> = {
  go: "bg-tone-go-bg text-tone-go",
  load: "bg-tone-load-bg text-tone-load",
  idle: "bg-tone-idle-bg text-tone-idle",
  warn: "bg-tone-warn-bg text-tone-warn",
  crit: "bg-tone-crit-bg text-tone-crit",
};

/**
 * Every trip status keeps its own colour — the same as in the mobile apps
 * (constants/trip-status.ts) and the status banners (trip-status-notices), so
 * a status reads the same on the phone and the desktop. The only place that
 * decides a trip status's colour on the web; `-400` text in dark mode keeps
 * the hue readable on graphite.
 */
export const TRIP_STATUS_CLASS: Record<TripStage | "NONE", string> = {
  ASSIGNED: "bg-blue-500/12 text-blue-600 border-blue-500/30 dark:text-blue-400",
  ACCEPTED: "bg-green-500/12 text-green-700 border-green-500/30 dark:text-green-400",
  ON_WAY: "bg-yellow-500/15 text-yellow-700 border-yellow-500/35 dark:text-yellow-400",
  ON_SITE: "bg-orange-500/12 text-orange-700 border-orange-500/30 dark:text-orange-400",
  ON_SITE_UNLOADING: "bg-orange-500/12 text-orange-700 border-orange-500/30 dark:text-orange-400",
  LOADED: "bg-purple-500/12 text-purple-600 border-purple-500/30 dark:text-purple-400",
  DELIVERED: "bg-cyan-500/12 text-cyan-700 border-cyan-500/30 dark:text-cyan-400",
  // No trip on the truck («Вільна» / «Без рейсу») — neutral slate, its own hue.
  NONE: "bg-slate-500/12 text-slate-600 border-slate-500/30 dark:text-slate-300",
};

/** Left stripe of a truck card / row in its status colour (repair → red). */
export const STATUS_STRIPE_CLASS: Record<TripStage | "NONE" | "REPAIR", string> = {
  ASSIGNED: "border-l-4 border-l-blue-500",
  ACCEPTED: "border-l-4 border-l-green-500",
  ON_WAY: "border-l-4 border-l-yellow-500",
  ON_SITE: "border-l-4 border-l-orange-500",
  ON_SITE_UNLOADING: "border-l-4 border-l-orange-500",
  LOADED: "border-l-4 border-l-purple-500",
  DELIVERED: "border-l-4 border-l-cyan-500",
  NONE: "border-l-4 border-l-slate-400",
  REPAIR: "border-l-4 border-l-red-500",
};

/** «Ремонт» badge (a truck without a trip that is in repair). */
export const REPAIR_BADGE_CLASS =
  "bg-red-500/12 text-red-600 border-red-500/30 dark:text-red-400";
