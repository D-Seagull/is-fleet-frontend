import type { TripStatus, StopType } from "@/hooks/use-trips";

/**
 * The dispatcher board (GET /planner/board). The column is decided by the
 * server from the truck's current trip; the client only groups and filters.
 */
export type BoardColumn = "FREE" | "LOADING" | "UNLOADING" | "PLANNED";

/** Left to right. Planned trips sit last — they haven't started yet. */
export const BOARD_COLUMNS: BoardColumn[] = ["FREE", "LOADING", "UNLOADING", "PLANNED"];

export type BoardScope = "my" | "all";

export interface BoardStop {
  id: string;
  type: StopType;
  order: number;
  name: string | null;
  address: string | null;
  coords: string | null;
  windowDate: string | null;
  windowStart: string | null;
  windowEnd: string | null;
}

export interface BoardMessage {
  content: string;
  kind: "text" | "file" | "voice";
  senderId: string;
  senderName: string;
  mine: boolean;
  createdAt: string;
}

export interface BoardTruck {
  id: string;
  plate: string;
  column: BoardColumn;
  manager: { id: string; firstName: string; lastName: string | null } | null;
  driver: {
    id: string;
    firstName: string;
    lastName: string | null;
    avatar: string | null;
    status?: "ONLINE" | "BUSY" | "AWAY" | "SLEEP" | "VACATION";
    statusUntil?: string | null;
    lastSeenAt?: string | null;
  } | null;
  trip: {
    id: string;
    title: string;
    status: TripStatus;
    orderNumber: string | null;
    nextStop: BoardStop | null;
    late: boolean;
  } | null;
  /** Open trips waiting behind the current one. */
  queued: number;
  /** Idle truck: where and when it finished its last trip. */
  lastDelivery: { address: string | null; at: string } | null;
  /** Newest message in a chat the caller takes part in; null = none. */
  lastMessage: BoardMessage | null;
}

export interface Board {
  /** Server wall clock, "YYYY-MM-DD HH:mm" in the caller's time zone. */
  now: string;
  trucks: BoardTruck[];
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, "");

/** Search by plate, driver, trip title or order number (spaces ignored). */
export function matchesBoardTruck(truck: BoardTruck, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  return [
    truck.plate,
    truck.driver?.firstName,
    truck.driver?.lastName,
    truck.driver ? `${truck.driver.firstName}${truck.driver.lastName ?? ""}` : "",
    truck.trip?.title,
    truck.trip?.orderNumber,
  ].some((v) => norm(v).includes(q));
}

/**
 * Trucks per column, filtered by the search. Inside a column: late ones
 * first, then those with unread messages, then by plate.
 */
export function groupBoard(
  trucks: BoardTruck[],
  query: string,
  unread: (truck: BoardTruck) => number = () => 0,
): Record<BoardColumn, BoardTruck[]> {
  const out: Record<BoardColumn, BoardTruck[]> = {
    FREE: [],
    LOADING: [],
    UNLOADING: [],
    PLANNED: [],
  };
  for (const t of trucks) {
    if (matchesBoardTruck(t, query)) out[t.column].push(t);
  }
  for (const col of BOARD_COLUMNS) {
    out[col].sort(
      (a, b) =>
        Number(!!b.trip?.late) - Number(!!a.trip?.late) ||
        Number(unread(b) > 0) - Number(unread(a) > 0) ||
        a.plate.localeCompare(b.plate),
    );
  }
  return out;
}

/**
 * "YYYY-MM-DD" relative to the board's "now": today / tomorrow / yesterday,
 * or null when it's further away (the caller prints the date itself).
 */
export function relativeDay(
  date: string,
  now: string,
): "today" | "tomorrow" | "yesterday" | null {
  const today = now.slice(0, 10);
  const shift = (d: string, days: number) => {
    const x = new Date(`${d}T00:00:00Z`);
    x.setUTCDate(x.getUTCDate() + days);
    return x.toISOString().slice(0, 10);
  };
  if (date === today) return "today";
  if (date === shift(today, 1)) return "tomorrow";
  if (date === shift(today, -1)) return "yesterday";
  return null;
}

/** "08:00–10:00", "08:00" or "" from a stop's time window. */
export function windowText(stop: Pick<BoardStop, "windowStart" | "windowEnd">): string {
  if (stop.windowStart && stop.windowEnd) return `${stop.windowStart}–${stop.windowEnd}`;
  return stop.windowStart ?? stop.windowEnd ?? "";
}
