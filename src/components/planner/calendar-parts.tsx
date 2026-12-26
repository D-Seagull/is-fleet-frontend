import { ArrowDownToLine, ArrowUpFromLine, MapPin, Plus, Ship, SquareParking, Stamp, Truck, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BoardTruck } from "@/lib/planner";
import { stopKind, type StopKind } from "@/lib/planner-calendar";

/** Looks shared by the calendar's detailed and small views. */

/** Trip colours: frame (--tc) and tint (--tt), light and dark. */
export const TONES = [
  "[--tc:var(--color-blue-600)] [--tt:var(--color-blue-50)] dark:[--tc:var(--color-blue-400)] dark:[--tt:color-mix(in_oklab,var(--color-blue-500)_14%,transparent)]",
  "[--tc:var(--color-violet-600)] [--tt:var(--color-violet-50)] dark:[--tc:var(--color-violet-400)] dark:[--tt:color-mix(in_oklab,var(--color-violet-500)_14%,transparent)]",
  "[--tc:var(--color-teal-600)] [--tt:var(--color-teal-50)] dark:[--tc:var(--color-teal-400)] dark:[--tt:color-mix(in_oklab,var(--color-teal-500)_14%,transparent)]",
  "[--tc:var(--color-pink-600)] [--tt:var(--color-pink-50)] dark:[--tc:var(--color-pink-400)] dark:[--tt:color-mix(in_oklab,var(--color-pink-500)_14%,transparent)]",
];

/** Stops as coloured circles with an icon. */
const STOP: Record<StopKind, { icon: LucideIcon; cls: string }> = {
  loading: { icon: ArrowDownToLine, cls: "bg-green-700 text-white dark:bg-green-400 dark:text-green-950" },
  customs: { icon: Stamp, cls: "bg-orange-700 text-white dark:bg-orange-400 dark:text-orange-950" },
  waypoint: { icon: MapPin, cls: "bg-amber-400 text-amber-950 dark:bg-yellow-300 dark:text-yellow-950" },
  unloading: { icon: ArrowUpFromLine, cls: "bg-red-700 text-white dark:bg-red-400 dark:text-red-950" },
};

export function StopDot({ kind }: { kind: StopKind }) {
  const { icon: Icon, cls } = STOP[kind];
  return (
    <span aria-hidden="true" className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-full", cls)}>
      <Icon className="h-2.5 w-2.5" strokeWidth={3} />
    </span>
  );
}

/** What a point of the map's route is: a stop as in the calendar, or the map's own. */
export type MapMark = StopKind | "parking" | "crossing" | "truck" | "new";

const MARK: Record<MapMark, { icon: LucideIcon; cls: string }> = {
  ...STOP,
  parking: { icon: SquareParking, cls: "bg-indigo-600 text-white" },
  crossing: { icon: Ship, cls: "bg-sky-700 text-white" },
  truck: { icon: Truck, cls: "bg-gray-900 text-white" },
  new: { icon: Plus, cls: "bg-gray-900 text-white" },
};

export function markOf(stop: Parameters<typeof stopKind>[0]): MapMark {
  if (stop.type === "PARKING") return "parking";
  if (stop.type === "CROSSING") return "crossing";
  return stopKind(stop);
}

/** The calendar's mark, big enough for the map and its list of points. */
export function RouteMark({ mark, className }: { mark: MapMark; className?: string }) {
  const { icon: Icon, cls } = MARK[mark];
  return (
    <span aria-hidden="true" className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", cls, className)}>
      <Icon className="size-3.5" strokeWidth={2.75} />
    </span>
  );
}

/** Every other day is a shade darker. */
export const SHADE = "color-mix(in oklab, var(--color-foreground) 6%, transparent)";
/** By the date, not the column: a day keeps its shade when weeks are added. */
export const isShaded = (date: string) => Math.round(Date.parse(`${date}T12:00:00Z`) / 86_400_000) % 2 === 0;
export const isWeekend = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay() % 6 === 0;
/** The same shades across a whole row of `span` days starting at `first`. */
export const dayStripes = (first: string, span: number) => {
  const [a, b] = isShaded(first) ? [SHADE, "transparent"] : ["transparent", SHADE];
  const w = 100 / span;
  return `repeating-linear-gradient(90deg, ${a} 0 ${w}%, ${b} ${w}% ${2 * w}%)`;
};
/** Strong enough to tell a weekend from a merely darker day. */
const WEEKEND = "color-mix(in oklab, var(--color-foreground) 11%, transparent)";
/** Weekends of the row, on top of the stripes; `days` starts with the row's first ones. */
export const weekendStripes = (days: string[]) => {
  const w = 100 / days.length;
  const week = days.slice(0, 7).map((d, i) => `${isWeekend(d) ? WEEKEND : "transparent"} ${i * w}% ${(i + 1) * w}%`);
  return `repeating-linear-gradient(90deg, ${week.join(", ")})`;
};

/** A row while a trip is dragged: under the pointer / can't take it. */
export type RowDrop = "over" | "no" | null;
export const rowDropClass = (drop: RowDrop) =>
  drop === "over" ? "bg-primary/15" : drop === "no" ? "opacity-35" : false;
/** The sticky truck cell stays opaque: the days scroll under it. */
export const truckDropClass = (drop: RowDrop) =>
  drop === "over"
    ? "bg-[color-mix(in_oklab,var(--color-primary)_18%,var(--color-background))] shadow-[inset_4px_0_0_var(--color-primary)]"
    : drop === "no" && "text-muted-foreground *:opacity-35";

/** The server needs a driver on the new truck; one standing in repair is no target (same as on the board). */
export const takesTrips = (truck: BoardTruck) => !!truck.driver && !(truck.repair && !truck.trip);
