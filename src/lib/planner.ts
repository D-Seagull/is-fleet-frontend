import type { TripStatus, StopType } from "@/hooks/use-trips";

/**
 * The dispatcher board (GET /planner/board). The column is decided by the
 * server from the truck's current trip; the client only groups and filters.
 */
/** The column a truck's current trip status puts it in (the server's `column`). */
export type StatusColumn = "FREE" | "LOADING" | "UNLOADING" | "QUEUED";
/**
 * Board columns. SCHEDULED ("Запланована") is not a trip status: the truck
 * has its instructions and needs no attention — it lands there when its day
 * plan goes out, or by hand.
 */
export type BoardColumn = StatusColumn | "SCHEDULED";

/** Left to right: free, at work, queued trips not started yet, then planned. */
export const BOARD_COLUMNS: BoardColumn[] = ["FREE", "LOADING", "UNLOADING", "QUEUED", "SCHEDULED"];

/** The column a card is shown in. */
export const displayColumn = (t: Pick<BoardTruck, "column" | "scheduled">): BoardColumn =>
  t.scheduled ? "SCHEDULED" : t.column;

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
  /** Column of the current trip's status (where it goes when not planned). */
  column: StatusColumn;
  /** In "Запланована": its day plan went out, or a dispatcher put it there. */
  scheduled?: boolean;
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
    /** The trip's manager — the only dispatcher who writes in its chat. */
    managerId?: string | null;
    /** The load went on in this run: ON_WAY / ON_SITE mean the unloading side. */
    loaded?: boolean;
    nextStop: BoardStop | null;
    late: boolean;
  } | null;
  /** Today's day plan already went to the driver. */
  planSent?: boolean;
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
    QUEUED: [],
    SCHEDULED: [],
  };
  for (const t of trucks) {
    if (matchesBoardTruck(t, query)) out[displayColumn(t)].push(t);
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

/** Same rule as the server's boardColumn (planner-board.ts), for optimistic moves. */
export function columnForStatus(status: TripStatus | null | undefined, loaded = false): StatusColumn {
  if (status === "ON_WAY" || status === "ON_SITE") return loaded ? "UNLOADING" : "LOADING";
  if (status === "LOADED") return "UNLOADING";
  if (status === "ASSIGNED" || status === "ACCEPTED") return "QUEUED";
  return "FREE";
}

/** Whether the load is on after a status change (back to queued = starts over). */
export function loadedAfter(status: TripStatus, before = false): boolean {
  if (status === "LOADED") return true;
  if (status === "ASSIGNED" || status === "ACCEPTED") return false;
  return before;
}

/** What dropping a card on another column does. */
export type BoardMove =
  | { kind: "status"; status: TripStatus; backward: boolean; unschedule?: boolean }
  | { kind: "newTask"; unschedule?: boolean }
  | { kind: "schedule" }
  | { kind: "unschedule" }
  | null;

type StatusMove = Extract<BoardMove, { kind: "status" | "newTask" }> | null;

const COLUMN_ORDER: Record<StatusColumn, number> = { QUEUED: 0, LOADING: 1, UNLOADING: 2, FREE: 3 };

/**
 * Between status columns:
 *   Free → Queued              opens the new-task form (no trip yet);
 *   Queued → Loading           ON_WAY (Unloading → Loading: not allowed — the
 *                              load is on; to start over, drag it to Queued);
 *   → Unloading               LOADED;
 *   → Free                    DELIVERED (finishes the current trip);
 *   → Queued                  ACCEPTED (back to "not set off yet").
 * Free → Loading / Unloading has no trip to move: not allowed (null).
 * `backward` = against the flow, the UI asks a second, sharper question.
 */
function statusMove(from: StatusColumn, to: StatusColumn): StatusMove {
  if (from === to) return null;
  if (from === "FREE") return to === "QUEUED" ? { kind: "newTask" } : null;
  const backward = COLUMN_ORDER[to] < COLUMN_ORDER[from];
  switch (to) {
    case "LOADING":
      return backward ? null : { kind: "status", status: "ON_WAY", backward };
    case "UNLOADING":
      return { kind: "status", status: "LOADED", backward };
    case "FREE":
      return { kind: "status", status: "DELIVERED", backward: false };
    case "QUEUED":
      return { kind: "status", status: "ACCEPTED", backward: true };
  }
}

/**
 * Dropping a card on a column. Into "Запланована": the truck is marked
 * planned (no status change). Out of it: back to its own status column just
 * takes the mark off; another status column also moves the trip.
 */
export function boardMove(
  truck: Pick<BoardTruck, "column" | "scheduled">,
  to: BoardColumn,
): BoardMove {
  if (displayColumn(truck) === to) return null;
  if (to === "SCHEDULED") return { kind: "schedule" };
  if (!truck.scheduled) return statusMove(truck.column, to);
  if (to === truck.column) return { kind: "unschedule" };
  const move = statusMove(truck.column, to);
  return move && { ...move, unschedule: true };
}

/** "08:00–10:00", "08:00" or "" from a stop's time window. */
export function windowText(stop: Pick<BoardStop, "windowStart" | "windowEnd">): string {
  if (stop.windowStart && stop.windowEnd) return `${stop.windowStart}–${stop.windowEnd}`;
  return stop.windowStart ?? stop.windowEnd ?? "";
}

/** The fixed way of an order, start to finish (the side status rail). */
export const FLOW_STEPS = [
  "ASSIGNED",
  "ACCEPTED",
  "TO_LOADING",
  "AT_LOADING",
  "LOADED",
  "TO_UNLOADING",
  "AT_UNLOADING",
  "DELIVERED",
] as const;
export type FlowStep = (typeof FLOW_STEPS)[number];

/** Where a status puts the trip on the way (ON_WAY / ON_SITE depend on the load). */
function flowIndex(status: TripStatus, loaded: boolean): number {
  switch (status) {
    case "ASSIGNED":
      return 0;
    case "ACCEPTED":
      return 1;
    case "ON_WAY":
      return loaded ? 5 : 2;
    case "ON_SITE":
      return loaded ? 6 : 3;
    case "LOADED":
      return 4;
    case "DELIVERED":
      return 7;
  }
}

/**
 * The order's steps from the start: each one passed (with when it was
 * reached — none if it was skipped), the current one, the rest ahead. A step
 * back clears the times after it, so the rail shows the run as it is now.
 */
export function flowSteps(history: {
  createdAt: string;
  events: { to: TripStatus; at: string }[];
}): { step: FlowStep; state: "done" | "current" | "ahead"; at: string | null }[] {
  const at: (string | null)[] = FLOW_STEPS.map(() => null);
  at[0] = history.createdAt;
  let current = 0;
  let loaded = false;
  for (const e of history.events) {
    loaded = loadedAfter(e.to, loaded);
    const i = flowIndex(e.to, loaded);
    for (let j = i + 1; j < at.length; j++) at[j] = null;
    at[i] = e.at;
    current = i;
  }
  return FLOW_STEPS.map((step, i) => ({
    step,
    state: i < current ? "done" : i === current ? "current" : "ahead",
    at: i <= current ? at[i] : null,
  }));
}
