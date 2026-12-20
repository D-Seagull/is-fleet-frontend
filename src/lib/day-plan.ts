import type { StopType, TripStop } from "@/hooks/use-trips";
import { stopLabel } from "@/lib/stop-types";

/**
 * "План на день" — the dispatcher's plan for one truck on one day, and the
 * chat message it becomes. The message is plain text in the dispatcher's
 * language (chat auto-translation handles the driver's).
 */

export const PAUSE_HOURS = [9, 11, 24, 45] as const;

export interface DayPlan {
  id: string;
  truckId: string;
  date: string;
  parkingName: string | null;
  parkingAddress: string | null;
  parkingCoords: string | null;
  parkingGuarded: boolean;
  pauseHours: number | null;
  arrivalTime: string | null;
  arrivalStopId: string | null;
  ref: string | null;
  info: string | null;
  alarmAt: string | null;
  alarmId: string | null;
  sentAt: string | null;
}

export interface SavedParking {
  id: string;
  name: string;
  address: string | null;
  coords: string | null;
  guarded: boolean;
}

/** What the form edits (everything but ids and bookkeeping). */
export interface DayPlanDraft {
  parkingName: string;
  parkingAddress: string;
  parkingCoords: string;
  parkingGuarded: boolean;
  pauseHours: number | null;
  arrivalTime: string;
  arrivalStopId: string | null;
  ref: string;
  info: string;
  /** "YYYY-MM-DDTHH:mm" local (datetime-local input), "" = no alarm. */
  alarmAt: string;
}

export const emptyDraft = (): DayPlanDraft => ({
  parkingName: "",
  parkingAddress: "",
  parkingCoords: "",
  parkingGuarded: false,
  pauseHours: null,
  arrivalTime: "",
  arrivalStopId: null,
  ref: "",
  info: "",
  alarmAt: "",
});

const pad = (n: number) => String(n).padStart(2, "0");

/** An ISO instant as a datetime-local value in this browser's zone. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function draftFromPlan(p: DayPlan | null | undefined): DayPlanDraft {
  if (!p) return emptyDraft();
  return {
    parkingName: p.parkingName ?? "",
    parkingAddress: p.parkingAddress ?? "",
    parkingCoords: p.parkingCoords ?? "",
    parkingGuarded: p.parkingGuarded,
    pauseHours: p.pauseHours,
    arrivalTime: p.arrivalTime ?? "",
    arrivalStopId: p.arrivalStopId,
    ref: p.ref ?? "",
    info: p.info ?? "",
    alarmAt: toLocalInput(p.alarmAt),
  };
}

/** True when the form says nothing at all (nothing to send). */
export function isEmptyDraft(d: DayPlanDraft): boolean {
  return (
    !d.parkingName.trim() &&
    !d.parkingAddress.trim() &&
    !d.parkingCoords.trim() &&
    d.pauseHours == null &&
    !d.arrivalTime &&
    !d.ref.trim() &&
    !d.info.trim()
  );
}

/** Does a stop happen on `date`? Overnight windows (a parking) cover every day they span. */
export function stopOnDate(s: Pick<TripStop, "windowDate" | "windowEndDate">, date: string): boolean {
  if (!s.windowDate) return false;
  if (s.windowDate === date) return true;
  return !!s.windowEndDate && s.windowDate < date && date <= s.windowEndDate;
}

/**
 * Stops the driver can be told to arrive at: loading / unloading / extra
 * stops still ahead. Crossings and parkings are not destinations.
 */
export function arrivalStops<T extends Pick<TripStop, "type">>(stops: T[]): T[] {
  return stops.filter((s) => s.type === "LOADING" || s.type === "UNLOADING" || s.type === "WAYPOINT");
}

export interface MessageText {
  /** planner.dayPlan.msg.* with values. */
  (key: string, values?: Record<string, string | number>): string;
}

/**
 * The chat message of a plan. Only what is filled goes in; the arrival stop
 * brings its address, coordinates and working hours of that day; a crossing
 * of that day is added (ferry/train/tunnel) — nothing else from the trip.
 */
export function composeDayPlanMessage(
  draft: DayPlanDraft,
  ctx: {
    date: string;
    stops: TripStop[];
    typeLabel: (type: StopType) => string;
    t: MessageText;
  },
): string {
  const { t } = ctx;
  const lines: string[] = [];
  const [, mm, dd] = ctx.date.split("-");
  lines.push(t("header", { date: `${dd}.${mm}` }));

  const name = draft.parkingName.trim();
  const address = draft.parkingAddress.trim();
  const coords = draft.parkingCoords.trim();
  if (name || address || coords) {
    const guarded = draft.parkingGuarded ? ` (${t("guarded")})` : "";
    lines.push(`${t("parking")}: ${name || address}${guarded}`);
    if (name && address) lines.push(address);
    if (coords) lines.push(`${t("coords")}: ${coords}`);
  }

  if (draft.pauseHours != null) lines.push(t("pause", { hours: draft.pauseHours }));

  const stop = draft.arrivalStopId
    ? ctx.stops.find((s) => s.id === draft.arrivalStopId)
    : undefined;
  if (draft.arrivalTime) {
    lines.push(
      stop
        ? t("arrivalAt", { time: draft.arrivalTime, stop: stopLabel(stop, ctx.typeLabel) })
        : t("arrival", { time: draft.arrivalTime }),
    );
  }
  if (stop) {
    if (stop.address) lines.push(stop.address);
    if (stop.coords) lines.push(`${t("coords")}: ${stop.coords}`);
    if (stopOnDate(stop, ctx.date) && stop.windowStart) {
      const hours = stop.windowEnd ? `${stop.windowStart}–${stop.windowEnd}` : stop.windowStart;
      lines.push(t("hours", { hours }));
    }
  }

  const ref = draft.ref.trim();
  if (ref) lines.push(t("ref", { ref }));

  for (const c of ctx.stops) {
    if (c.type !== "CROSSING" || !stopOnDate(c, ctx.date)) continue;
    const when = c.windowStart ? ` ${c.windowStart}` : "";
    const where = c.address ? ` — ${c.address}` : "";
    lines.push(`${stopLabel(c, ctx.typeLabel)}${when}${where}`);
  }

  const info = draft.info.trim();
  if (info) lines.push("", info);
  return lines.join("\n");
}
