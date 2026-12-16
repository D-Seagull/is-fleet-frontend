/**
 * Pure helpers for the truck Chat tab when the truck has no trip in progress:
 * the "Рейсу немає · Останній: …" status line and the driver DM under it.
 */

/**
 * The truck's most recent finished trip — the newest DELIVERED one by
 * `updatedAt`. A delivered trip is not edited any more, so its `updatedAt`
 * is the moment it was marked delivered (the API has no separate
 * deliveredAt). Null when the truck has never finished a trip.
 */
export function lastFinishedTrip<
  T extends {
    status: string;
    updatedAt: string;
    createdAt: string;
    deletedAt?: string | null;
  },
>(trips: T[] | undefined | null): T | null {
  let best: T | null = null;
  let bestAt = -Infinity;
  for (const trip of trips ?? []) {
    if (trip.status !== "DELIVERED" || trip.deletedAt) continue;
    const at = Date.parse(trip.updatedAt || trip.createdAt);
    const time = Number.isNaN(at) ? -Infinity : at;
    if (best === null || time > bestAt) {
      best = trip;
      bestAt = time;
    }
  }
  return best;
}

/** "DD.MM" in local time; "DD.MM.YY" when it is not the current year. */
export function formatDayMonth(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  if (d.getFullYear() === now.getFullYear()) return `${dd}.${mm}`;
  return `${dd}.${mm}.${String(d.getFullYear()).slice(-2)}`;
}

/**
 * Who the tab's built-in DM is with: the driver (or, in the driver app, the
 * truck's manager) — only while no trip chat is shown. Null keeps the old
 * placeholder: a trip is open, nobody to write to, or it would be yourself.
 */
export function noTripDmPeer({
  hasTrip,
  peerId,
  meId,
}: {
  hasTrip: boolean;
  peerId: string | null | undefined;
  meId: string | null | undefined;
}): string | null {
  if (hasTrip || !peerId) return null;
  if (meId && peerId === meId) return null;
  return peerId;
}
