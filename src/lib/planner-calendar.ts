import type { StopType, TripStatus } from "@/hooks/use-trips";
import { FLOW_STEPS, flowIndex } from "@/lib/planner";

/**
 * The calendar plan (GET /planner/calendar): trucks are rows, days are
 * columns. Each trip is one coloured frame across its days; the day cells
 * show its loading / customs / unloading stops and the day-plan state.
 */
export interface CalendarStop {
  id: string;
  type: StopType;
  order: number;
  name: string | null;
  address: string | null;
  windowDate: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  windowEndDate: string | null;
}

export interface CalendarTrip {
  id: string;
  truckId: string;
  title: string;
  status: TripStatus;
  orderNumber: string | null;
  stops: CalendarStop[];
  /** The load went on in this run (ON_WAY / ON_SITE = to unloading). */
  loaded: boolean;
  /** The truck's current trip (the others still open are queued). */
  current: boolean;
}

export interface CalendarData {
  from: string;
  to: string;
  trips: CalendarTrip[];
  plans: { truckId: string; date: string; sent: boolean }[];
}

/** "YYYY-MM-DD" + n days. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The Monday of the week `date` is in. */
export function weekStart(date: string): string {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((day + 6) % 7));
}

export const calendarDays = (from: string, n: number) =>
  Array.from({ length: n }, (_, i) => addDays(from, i));

/** Done share of the order's 8 steps, 0–100 (queued trips show none). */
export function tripProgress(trip: Pick<CalendarTrip, "status" | "loaded">): number {
  return Math.round((flowIndex(trip.status, trip.loaded) / (FLOW_STEPS.length - 1)) * 100);
}

/** A queued trip: still open, not the truck's current one. */
export const isQueued = (trip: Pick<CalendarTrip, "status" | "current">) =>
  !trip.current && trip.status !== "DELIVERED";

/** First → last day of the trip's dated stops, or null if none has a date. */
export function tripSpan(trip: Pick<CalendarTrip, "stops">): { first: string; last: string } | null {
  const dates = trip.stops
    .flatMap((s) => [s.windowDate, s.windowEndDate])
    .filter((d): d is string => !!d)
    .sort();
  return dates.length ? { first: dates[0], last: dates[dates.length - 1] } : null;
}

/** Stop types the calendar shows (parkings and ferries stay in the day plan). */
export const CALENDAR_STOP_TYPES: StopType[] = ["LOADING", "WAYPOINT", "UNLOADING"];

const COUNTRY: Record<string, string> = {
  україна: "UA", ukraine: "UA", украина: "UA",
  polska: "PL", poland: "PL", польща: "PL", polen: "PL", lenkija: "PL",
  deutschland: "DE", germany: "DE", німеччина: "DE", niemcy: "DE", vokietija: "DE",
  česko: "CZ", czechia: "CZ", "czech republic": "CZ", чехія: "CZ", czechy: "CZ",
  slovensko: "SK", slovakia: "SK", словаччина: "SK", słowacja: "SK",
  lietuva: "LT", lithuania: "LT", литва: "LT", litwa: "LT",
  latvija: "LV", latvia: "LV", латвія: "LV", łotwa: "LV",
  eesti: "EE", estonia: "EE", естонія: "EE",
  france: "FR", франція: "FR", francja: "FR", frankreich: "FR",
  italia: "IT", italy: "IT", італія: "IT", włochy: "IT", italien: "IT",
  españa: "ES", spain: "ES", іспанія: "ES", hiszpania: "ES",
  nederland: "NL", netherlands: "NL", нідерланди: "NL", holandia: "NL",
  belgië: "BE", belgique: "BE", belgium: "BE", бельгія: "BE", belgia: "BE",
  österreich: "AT", austria: "AT", австрія: "AT",
  schweiz: "CH", suisse: "CH", switzerland: "CH", швейцарія: "CH", szwajcaria: "CH",
  magyarország: "HU", hungary: "HU", угорщина: "HU", węgry: "HU",
  românia: "RO", romania: "RO", румунія: "RO", rumunia: "RO",
  moldova: "MD", молдова: "MD",
  danmark: "DK", denmark: "DK", данія: "DK",
  sverige: "SE", sweden: "SE", швеція: "SE",
  "united kingdom": "GB", uk: "GB", "great britain": "GB", england: "GB", англія: "GB",
};

/** Old one-letter country marks before a postcode ("D-12099", "I-36010"). */
const ONE_LETTER: Record<string, string> = { D: "DE", I: "IT", F: "FR", A: "AT", B: "BE", E: "ES", H: "HU", S: "SE", L: "LU" };

/**
 * "PL 80-557" from a free-form address: the country (a 2-letter code before
 * the postcode, or the country name at the end) and the postcode. Either
 * part may be missing; null when there is neither.
 */
export function placeCode(address: string | null | undefined): string | null {
  if (!address) return null;
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  let country = COUNTRY[parts[parts.length - 1]?.toLowerCase() ?? ""] ?? null;
  // "DE-21129", "PL 80-557", "D-21129", then plain "80-557", "02094", "190 00".
  const prefixed = address.match(/\b([A-Z]{1,2})[-\s](\d{2}-\d{3}|\d{3}\s\d{2}|\d{4,5})\b/);
  const plain = address.match(/\b(\d{2}-\d{3}|\d{3}\s\d{2}|\d{4,6})\b/);
  let code = prefixed?.[2] ?? plain?.[1] ?? null;
  if (prefixed && !country) country = prefixed[1].length === 2 ? prefixed[1] : (ONE_LETTER[prefixed[1]] ?? null);
  // UK postcodes ("PR5 8AD", "GB PR5 8AD").
  if (!code) {
    const uk = address.match(/(?:\b(GB|UK)[\s-])?\b([A-Z]{1,2}\d[A-Z\d]?\s\d[A-Z]{2})\b/);
    if (uk) {
      code = uk[2];
      if (uk[1] && !country) country = "GB";
    }
  }
  const out = [country, code].filter(Boolean).join(" ");
  return out || null;
}

/** "08:00–10:00", "08:00" or "" ("00:00–00:00" from an order = no time given). */
const windowOf = (s: CalendarStop) =>
  s.windowStart && !(s.windowStart === "00:00" && (!s.windowEnd || s.windowEnd === "00:00")) ? (s.windowEnd && s.windowEnd !== s.windowStart ? `${s.windowStart}–${s.windowEnd}` : s.windowStart) : "";

export interface CalendarChip {
  stopId: string;
  tripId: string;
  type: StopType;
  /** Country + postcode, or the stop's name / start of the address. */
  place: string;
  time: string;
  address: string;
}

export interface CalendarBar {
  trip: CalendarTrip;
  /** Index of the first / last shown day (clipped to the range). */
  start: number;
  end: number;
  /** The trip goes on before / after the shown days. */
  cutStart: boolean;
  cutEnd: boolean;
  /** Colour of the trip, 0–3, different from its neighbours in the row. */
  tone: number;
  lane: number;
}

export interface CalendarCell {
  date: string;
  /** The trip whose frame the cell belongs to (the earliest-lane one). */
  bar: CalendarBar | null;
  chips: CalendarChip[];
  /** Inside a trip, no stop that day. */
  transit: boolean;
  plan: "sent" | "draft" | null;
}

export interface CalendarRow {
  truckId: string;
  bars: CalendarBar[];
  lanes: number;
  cells: CalendarCell[];
}

/**
 * One truck's row: the trip frames laid out in lanes (overlapping trips go
 * one under another), and per day its stops and plan state. Trips without a
 * dated stop, or outside the days, are left out.
 */
export function calendarRow(
  truckId: string,
  days: string[],
  trips: CalendarTrip[],
  plans: CalendarData["plans"],
): CalendarRow {
  const first = days[0];
  const last = days[days.length - 1];
  const spans = trips
    .filter((t) => t.truckId === truckId)
    .map((trip) => ({ trip, span: tripSpan(trip) }))
    .filter((x): x is { trip: CalendarTrip; span: { first: string; last: string } } =>
      !!x.span && x.span.last >= first && x.span.first <= last,
    )
    .sort((a, b) => a.span.first.localeCompare(b.span.first) || a.span.last.localeCompare(b.span.last));

  const laneEnds: number[] = [];
  const bars: CalendarBar[] = spans.map(({ trip, span }, i) => {
    const start = span.first < first ? 0 : days.indexOf(span.first);
    const end = span.last > last ? days.length - 1 : days.indexOf(span.last);
    let lane = laneEnds.findIndex((e) => e < start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = end;
    return {
      trip,
      start,
      end,
      cutStart: span.first < first,
      cutEnd: span.last > last,
      tone: i % 4,
      lane,
    };
  });

  const planOn = new Map(plans.filter((p) => p.truckId === truckId).map((p) => [p.date, p.sent]));
  const cells: CalendarCell[] = days.map((date, i) => {
    const covering = bars.filter((b) => b.start <= i && i <= b.end).sort((a, b) => a.lane - b.lane);
    const chips: CalendarChip[] = covering
      .flatMap((b) =>
        b.trip.stops
          .filter((s) => s.windowDate === date && CALENDAR_STOP_TYPES.includes(s.type))
          .map((s) => ({
            stopId: s.id,
            tripId: b.trip.id,
            type: s.type,
            // The address before the stop's label: a waypoint's label comes in
            // the driver's language ("Odprawa celna"); it stays in the tooltip.
            place: placeCode(s.address) ?? (s.address?.trim().slice(0, 24) || s.name || ""),
            time: windowOf(s),
            address: [s.name, s.address].filter(Boolean).join(" · "),
          })),
      )
      .sort((a, b) => a.time.localeCompare(b.time));
    const plan = planOn.has(date) ? (planOn.get(date) ? "sent" : "draft") : null;
    return { date, bar: covering[0] ?? null, chips, transit: covering.length > 0 && chips.length === 0, plan };
  });

  return { truckId, bars, lanes: Math.max(1, laneEnds.length), cells };
}
