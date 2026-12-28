"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { format, parseISO } from "date-fns";
import { AlignJustify, CalendarRange, ChevronLeft, ChevronRight, Grid3x3, Loader2, Rows2, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { fullName } from "@/lib/format";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { LicensePlate } from "@/components/license-plate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useBoardDrag } from "@/hooks/use-board-drag";
import { useDragPan } from "@/hooks/use-drag-pan";
import { usePlannerCalendar } from "@/hooks/use-planner";
import type { BoardTruck } from "@/lib/planner";
import { groupByManager, type ManagerGroup, type PlannerPick } from "@/lib/planner-scope";
import {
  addDays,
  calendarDays,
  calendarRow,
  daysBetween,
  isQueued,
  periodDays,
  shiftTrip,
  tripProgress,
  tripSpan,
  weekStart,
  type CalendarBar,
  type CalendarCell,
  type CalendarChip,
  type CalendarTrip,
  type PackedBar,
} from "@/lib/planner-calendar";
import {
  dayStripes,
  isShaded,
  rowDropClass,
  SHADE,
  StopDot,
  takesTrips,
  TONES,
  truckDropClass,
  type RowDrop,
} from "@/components/planner/calendar-parts";
import { IdleBadge } from "@/components/planner/idle-badge";
import { TruckStats } from "@/components/planner/manager-picker";
import { MemoMark } from "@/components/planner/truck-memo";
import { SmallTruckRow, type SmallView } from "@/components/planner/calendar-small-row";

type Span = "queue" | 7 | 14 | 30 | "custom";

/** How much of each trip is shown: everything, a titled bar, or a bar with icons. */
type Density = "full" | SmallView;
const DENSITIES = [
  ["full", Rows2],
  ["compact", AlignJustify],
  ["overview", Grid3x3],
] as const;
/**
 * Width of the sticky truck column and the least width of a day (px), and the
 * least days the "to the end of the queue" period covers.
 */
const LAYOUT: Record<Density, { truckCol: number; day: number; minDays: number }> = {
  full: { truckCol: 170, day: 92, minDays: 7 },
  compact: { truckCol: 190, day: 62, minDays: 14 },
  overview: { truckCol: 124, day: 32, minDays: 28 },
};
/** Remembered on this device. */
const DENSITY_KEY = "planner.calendarDensity";
const readDensity = (): Density => {
  const v = localStorage.getItem(DENSITY_KEY);
  return v === "compact" || v === "overview" ? v : "full";
};

/** The scroll distance that counts as "at the edge" (px), the most days loaded at once. */
const EDGE = 60;
const MAX_DAYS = 126;

const LANE_H = 40;

/** A free day. */
const HATCH = "repeating-linear-gradient(135deg, transparent 0 6px, var(--color-muted) 6px 12px)";
/**
 * The calendar plan: the board's trucks as rows, days as columns. Each trip
 * is one coloured frame across its days (title, order №, progress); the day
 * cells show its loading / customs / unloading stops and the day plan.
 * A cell opens the day plan for that date, a trip header its task.
 */
export function CalendarView({
  trucks,
  pick,
  groupsFor,
  now,
  today,
  canPlan,
  onOpenPlan,
  onOpenTask,
  onReassign,
  onShift,
  onDeleteDraft,
}: {
  trucks: BoardTruck[];
  /** Whose trucks these are. */
  pick: PlannerPick;
  /** My id: group the rows by manager, mine first. None = plain rows. */
  groupsFor?: string;
  /** The board's wall clock, "YYYY-MM-DD HH:mm". */
  now: string;
  /** Its date. */
  today: string;
  canPlan: (truck: BoardTruck) => boolean;
  onOpenPlan: (truck: BoardTruck, date: string) => void;
  onOpenTask: (truck: BoardTruck, tripId: string) => void;
  /** A trip dropped on another truck: the caller asks what to do. */
  onReassign: (trip: CalendarTrip, from: BoardTruck, to: BoardTruck) => void;
  /** A trip dropped on another day of its own row: `moved` has the new dates. */
  onShift: (trip: CalendarTrip, moved: CalendarTrip, days: number) => void;
  onDeleteDraft: (truck: BoardTruck, date: string) => void;
}) {
  const t = useTranslations("planner.calendar");
  const locale = dateFnsLocale(useLocale());
  // The loaded days: from a Monday, `days` long — null = up to the end of
  // the queue (the server decides). Scrolling near an edge adds a week.
  const [preset, setPreset] = useState<Span>("queue");
  const [range, setRange] = useState<{ from: string; days: number | null }>(() => ({
    from: weekStart(today),
    days: null,
  }));
  const from = range.from;
  const [focus, setFocus] = useState<string | null>(null);
  const { data, isLoading, isFetching } = usePlannerCalendar(pick, from, range.days);
  // The queue range comes from the server; a week until it answers.
  // (The small views show more days: past the queue's end there are no trips to load.)
  const [density, setDensity] = useState<Density>(readDensity);
  const { truckCol, day: minDay, minDays } = LAYOUT[density];
  const count =
    range.days ?? Math.max(minDays, data && data.from === from ? daysBetween(data.from, data.to) + 1 : 7);
  const days = useMemo(() => calendarDays(from, count), [from, count]);

  const dayWidth = density === "full" && count <= 7 ? 120 : minDay;
  const cols = `${truckCol}px repeat(${count}, minmax(${dayWidth}px, 1fr))`;

  // --- Scrolling: keep the day in view while weeks are added, extend at the edges.
  const scroller = useRef<HTMLDivElement>(null);
  const keep = useRef<{ day: string; offset: number } | "start" | null>(null);
  const extending = useRef(false);
  const [visible, setVisible] = useState<{ first: string; last: string } | null>(null);

  const headers = () =>
    Array.from(scroller.current?.querySelectorAll<HTMLElement>("[data-day]") ?? []);
  /** The first / last day header not hidden behind the truck column. */
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return null;
    const left = el.scrollLeft + truckCol;
    const right = el.scrollLeft + el.clientWidth;
    const seen = headers().filter((h) => h.offsetLeft + h.offsetWidth > left + 4 && h.offsetLeft < right - 4);
    return seen.length ? { first: seen[0], last: seen[seen.length - 1] } : null;
  }, [truckCol]);
  const updateVisible = useCallback(() => {
    const m = measure();
    const next = m ? { first: m.first.dataset.day!, last: m.last.dataset.day! } : null;
    // Same days = same state: no re-render of the grid on every scrolled pixel.
    setVisible((prev) => (prev?.first === next?.first && prev?.last === next?.last ? prev : next));
  }, [measure]);

  /** Load one more week before / after, keeping what's on screen in place. */
  const extend = useCallback(
    (side: "before" | "after") => {
      if (extending.current) return;
      const m = measure();
      const el = scroller.current;
      // At the very start the grid's margin shows: flush with the truck
      // column instead, or a strip of the day before would peek out.
      if (m && el) {
        keep.current = { day: m.first.dataset.day!, offset: Math.min(m.first.offsetLeft - el.scrollLeft, truckCol) };
      }
      extending.current = true;
      setRange(({ from: f }) => {
        let start = side === "before" ? addDays(f, -7) : f;
        let n = count + 7;
        // Don't grow forever: drop a week from the other end.
        if (n > MAX_DAYS) {
          n = MAX_DAYS;
          if (side === "after") start = addDays(f, 7);
        }
        return { from: start, days: n };
      });
    },
    [count, measure, truckCol],
  );

  useEffect(() => {
    if (!isFetching) extending.current = false;
  }, [isFetching, range]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const k = keep.current;
    keep.current = null;
    if (k === "start") el.scrollLeft = 0;
    else if (k) {
      const h = el.querySelector<HTMLElement>(`[data-day="${k.day}"]`);
      if (h) el.scrollLeft = h.offsetLeft - k.offset;
    }
    // The date range label follows on the next frame.
    const id = requestAnimationFrame(updateVisible);
    return () => cancelAnimationFrame(id);
  }, [from, count, density, isLoading, updateVisible]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    updateVisible();
    // The whole period fits on screen: leave it as picked (arrows and dragging add weeks).
    if (el.scrollWidth <= el.clientWidth) return;
    if (el.scrollLeft < EDGE) extend("before");
    else if (el.scrollLeft + el.clientWidth > el.scrollWidth - EDGE) extend("after");
  };

  const onPan = useDragPan(extend);

  /** The day under the pointer (null over the truck column). */
  const dayAt = (x: number): string | null => {
    const el = scroller.current;
    if (!el || x < el.getBoundingClientRect().left + truckCol) return null;
    const h = headers().find((d) => {
      const r = d.getBoundingClientRect();
      return x >= r.left && x < r.right;
    });
    return h?.dataset.day ?? null;
  };
  const grabbed = useRef<string | null>(null);

  // A trip dragged by its header: onto another truck's row, or along its own
  // row to other dates (it moves by as many days as the pointer did).
  const truckById = useMemo(() => new Map(trucks.map((x) => [x.id, x])), [trucks]);
  const { dragged, over, onPointerDown: onTripDrag } = useBoardDrag<CalendarTrip, `truck:${string}` | `shift:${number}`>({
    ghostWidth: 260,
    targetAt: (trip, under, _y, x) => {
      const to = truckById.get(under.closest<HTMLElement>("[data-calendar-truck]")?.dataset.calendarTruck ?? "");
      if (!to) return null;
      if (to.id !== trip.truckId) return takesTrips(to) ? `truck:${to.id}` : null;
      const day = dayAt(x);
      if (!day || !grabbed.current || !canPlan(to)) return null;
      const n = daysBetween(grabbed.current, day);
      return shiftTrip(trip, n) ? `shift:${n}` : null;
    },
    onDrop: (trip, target) => {
      const from = truckById.get(trip.truckId);
      if (target.startsWith("shift:")) {
        const n = Number(target.slice("shift:".length));
        const moved = shiftTrip(trip, n);
        if (moved) onShift(trip, moved, n);
        return;
      }
      const to = truckById.get(target.slice("truck:".length));
      if (from && to) onReassign(trip, from, to);
    },
  });
  const startTripDrag = (trip: CalendarTrip, e: ReactPointerEvent<HTMLElement>) => {
    grabbed.current = dayAt(e.clientX);
    onTripDrag(trip, e);
  };

  // While a trip is dragged to other dates, its row already shows them.
  const preview = useMemo(
    () => (dragged && over?.startsWith("shift:") ? shiftTrip(dragged, Number(over.slice("shift:".length))) : null),
    [dragged, over],
  );
  const previewSpan = preview && tripSpan(preview);
  const [folded, setFolded] = useState<ReadonlySet<string | null>>(new Set());
  const fold = (id: string | null) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const sections = useMemo(() => {
    const trips = (data?.trips ?? []).map((x) => (x.id === preview?.id ? preview : x));
    const shown = groupsFor
      ? groupByManager(trucks, groupsFor).map((group) => ({ group, trucks: folded.has(group.id) ? [] : group.trucks }))
      : [{ group: null, trucks }];
    return shown.map(({ group, trucks: list }) => ({
      group,
      rows: list.map((truck) => ({ truck, row: calendarRow(truck.id, days, trips, data?.plans ?? [], data?.memos) })),
    }));
  }, [trucks, groupsFor, folded, days, data, preview]);

  const rowDrop = (truck: BoardTruck): RowDrop => {
    if (!dragged || dragged.truckId === truck.id) return null;
    if (over === `truck:${truck.id}`) return "over";
    return takesTrips(truck) ? null : "no";
  };

  /** Arrows: a week along; past the loaded days, load another one. */
  const step = (dir: -1 | 1) => {
    const el = scroller.current;
    const w = headers()[0]?.offsetWidth ?? dayWidth;
    if (!el) return;
    const atEdge = dir < 0 ? el.scrollLeft < EDGE : el.scrollLeft + el.clientWidth > el.scrollWidth - EDGE;
    if (atEdge) extend(dir < 0 ? "before" : "after");
    else el.scrollBy({ left: dir * 7 * w, behavior: "smooth" });
  };

  const show = (p: Span, start: string, n: number | null) => {
    setPreset(p);
    keep.current = "start";
    // Same range again: nothing re-renders, so go back to its start here.
    if (scroller.current) scroller.current.scrollLeft = 0;
    setRange({ from: start, days: n });
  };
  const todayAt = days.indexOf(today);
  const reset = (p: Exclude<Span, "custom">) => show(p, weekStart(today), p === "queue" ? null : p);
  /** "Today": the same period, from this week (a custom one keeps its length). */
  const [customDays, setCustomDays] = useState(7);
  const goToday = () => (preset === "custom" ? show("custom", weekStart(today), customDays) : reset(preset));

  /** Another size, the same first day on screen. */
  const pickDensity = (d: Density) => {
    const el = scroller.current;
    const m = measure();
    keep.current =
      m && el && el.scrollLeft > EDGE ? { day: m.first.dataset.day!, offset: LAYOUT[d].truckCol } : "start";
    localStorage.setItem(DENSITY_KEY, d);
    setDensity(d);
  };

  const shown = visible ?? { first: from, last: days[days.length - 1] };
  const rangeLabel = `${format(parseISO(shown.first), "d MMM", { locale })} – ${format(parseISO(shown.last), "d MMM yyyy", { locale })}`;
  const dim = (tripId: string | undefined) => !dragged && focus !== null && tripId !== focus && "opacity-35";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <button
          type="button"
          onClick={() => step(-1)}
          aria-label={t("prev")}
          className="rounded-md border p-1.5 hover:bg-accent"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="min-w-44 text-center text-sm font-semibold">{rangeLabel}</span>
        <button
          type="button"
          onClick={() => step(1)}
          aria-label={t("next")}
          className="rounded-md border p-1.5 hover:bg-accent"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={goToday}
          className="rounded-md border px-3 py-1 text-sm hover:bg-accent"
        >
          {t("today")}
        </button>
        <div role="group" aria-label={t("span")} className="flex rounded-lg border bg-muted p-0.5">
          {(["queue", 7, 14, 30] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={preset === n}
              onClick={() => reset(n)}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                preset === n ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {n === "queue" ? t("toQueueEnd") : t("days", { count: n })}
            </button>
          ))}
          <CustomPeriod
            active={preset === "custom"}
            shown={shown}
            onApply={(start, n) => {
              setCustomDays(n);
              show("custom", start, n);
            }}
          />
        </div>
        {isFetching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        <Legend />
      </div>

      {isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div
          ref={scroller}
          onScroll={onScroll}
          onPointerDown={onPan}
          data-board-scroll
          // No side padding here: the sticky truck column has to sit at the very edge.
          className="relative min-h-0 flex-1 cursor-grab overflow-auto pb-4 data-panning:cursor-grabbing data-panning:[&_*]:cursor-grabbing"
          onMouseLeave={() => setFocus(null)}
        >
          <div
            // overflow-clip, not hidden: sticky header and truck column stay live.
            className="relative mx-4 grid overflow-clip rounded-xl border text-sm"
            style={{ gridTemplateColumns: cols, minWidth: truckCol + count * dayWidth }}
          >
            {/* Today, over every row: free days, trips and weekends alike. */}
            {todayAt >= 0 && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 z-[2] border-x border-primary/50 bg-primary/7"
                style={{
                  left: `calc(${truckCol}px + (100% - ${truckCol}px) * ${todayAt / count})`,
                  width: `calc((100% - ${truckCol}px) / ${count})`,
                }}
              />
            )}
            {/* Header */}
            <div className="sticky top-0 left-0 z-30 flex items-center border-r border-b bg-muted px-2">
              <div role="group" aria-label={t("density.label")} className="flex rounded-md border bg-background/60 p-0.5">
                {DENSITIES.map(([d, Icon]) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => pickDensity(d)}
                    aria-pressed={density === d}
                    aria-label={t(`density.${d}`)}
                    title={t(`density.${d}`)}
                    className={cn(
                      "flex h-6 w-7 items-center justify-center rounded transition-colors",
                      density === d
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
            {days.map((d) => (
              <div
                key={d}
                data-day={d}
                className={cn(
                  "sticky top-0 z-20 border-r border-b bg-muted py-1.5 text-center text-xs text-muted-foreground last:border-r-0",
                  density !== "full" && "flex flex-col justify-center leading-tight",
                  isShaded(d) && "bg-[color-mix(in_oklab,var(--color-foreground)_7%,var(--color-muted))]",
                  d === today && "bg-[color-mix(in_oklab,var(--color-primary)_30%,var(--color-muted))] font-semibold text-foreground",
                  // Where the dragged trip would be.
                  previewSpan &&
                    previewSpan.first <= d &&
                    d <= previewSpan.last &&
                    "bg-primary font-semibold text-primary-foreground",
                )}
              >
                {density === "overview" ? (
                  <>
                    <span className="text-[10px] capitalize">{format(parseISO(d), "EEEEEE", { locale })}</span>
                    <span title={format(parseISO(d), "d MMMM yyyy", { locale })}>{format(parseISO(d), "d")}</span>
                  </>
                ) : (
                  <span className="capitalize">{format(parseISO(d), "EEEEEE dd.MM", { locale })}</span>
                )}
                {density === "full" && d === today && <span className="block">{t("todayMark")}</span>}
              </div>
            ))}

            {sections.map(({ group, rows }) => (
              <Fragment key={group ? (group.id ?? "none") : "all"}>
                {group && (
                  <GroupHeader
                    group={group}
                    mine={group.id === groupsFor}
                    open={!folded.has(group.id)}
                    onToggle={() => fold(group.id)}
                  />
                )}
                {rows.map(({ truck, row }) => {
                  const shared = {
                    truck,
                    now,
                    truckCol,
                    bars: row.bars,
                    lanes: row.lanes,
                    dim,
                    setFocus,
                    onOpenTask: (tripId: string) => onOpenTask(truck, tripId),
                    draggedId: dragged?.id,
                    previewing: !!preview,
                    drop: rowDrop(truck),
                    onTripDrag: startTripDrag,
                  };
                  return density === "full" ? (
                    <TruckRow
                      key={truck.id}
                      {...shared}
                      cells={row.cells}
                      span={count}
                      canPlan={canPlan(truck)}
                      onOpenPlan={(date) => onOpenPlan(truck, date)}
                      onDeleteDraft={(date) => onDeleteDraft(truck, date)}
                    />
                  ) : (
                    <SmallTruckRow key={truck.id} {...shared} view={density} days={days} cells={row.cells} onOpenPlan={(date) => canPlan(truck) && onOpenPlan(truck, date)} />
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A manager's name over their trucks, with what needs an eye; folds the group. */
function GroupHeader({
  group,
  mine,
  open,
  onToggle,
}: {
  group: ManagerGroup;
  mine: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("planner.team");
  return (
    <div className="border-b bg-muted" style={{ gridColumn: "1 / -1" }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        // Stays in view while the days scroll by.
        className="sticky left-0 flex max-w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm"
      >
        <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden="true" />
        <b className="truncate font-semibold">{group.name ?? t(mine ? "me" : "none")}</b>
        <span className="shrink-0 text-xs text-muted-foreground">{t("trucks", { count: group.trucks.length })}</span>
        <TruckStats trucks={group.trucks} />
      </button>
    </div>
  );
}

/** "Period": any from–to dates, up to MAX_DAYS. Opens with the days on screen. */
function CustomPeriod({
  active,
  shown,
  onApply,
}: {
  active: boolean;
  shown: { first: string; last: string };
  onApply: (from: string, days: number) => void;
}) {
  const t = useTranslations("planner.calendar");
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const n = periodDays(start, end, MAX_DAYS);
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        if (v) {
          setStart(shown.first);
          setEnd(shown.last);
        }
        setOpen(v);
      }}
    >
      <PopoverTrigger
        aria-pressed={active}
        className={cn(
          "flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition-colors",
          active ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
        {t("custom")}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!n) return;
            onApply(start, n);
            setOpen(false);
          }}
        >
          <div className="flex gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("customFrom")}
              <Input type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("customTo")}
              <Input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          {start && end && !n && (
            <p role="alert" className="text-xs text-destructive">{t("customError", { max: MAX_DAYS })}</p>
          )}
          <Button type="submit" size="sm" disabled={!n}>{t("customApply")}</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function TruckRow({
  truck,
  now,
  truckCol,
  bars,
  lanes,
  cells,
  span,
  canPlan,
  dim,
  setFocus,
  onOpenPlan,
  onOpenTask,
  onDeleteDraft,
  draggedId,
  previewing,
  drop,
  onTripDrag,
}: {
  truck: BoardTruck;
  now: string;
  truckCol: number;
  bars: PackedBar[];
  lanes: number;
  cells: CalendarCell[];
  span: number;
  canPlan: boolean;
  dim: (tripId: string | undefined) => string | false;
  setFocus: (id: string | null) => void;
  onOpenPlan: (date: string) => void;
  onOpenTask: (tripId: string) => void;
  onDeleteDraft: (date: string) => void;
  /** The trip being dragged (of any truck). */
  draggedId: string | undefined;
  /** ...and shown at its new dates. */
  previewing: boolean;
  drop: RowDrop;
  onTripDrag: (trip: CalendarTrip, e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const t = useTranslations("planner");
  const dropCls = rowDropClass(drop);
  return (
    <>
      <div
        data-calendar-truck={truck.id}
        className={cn(
          "sticky left-0 z-10 row-span-2 flex flex-col justify-center gap-1 border-r border-b bg-background px-2.5 py-2",
          truckDropClass(drop),
        )}
      >
        <LicensePlate plate={truck.plate} className="self-start" />
        <span className="truncate text-xs text-muted-foreground">
          {truck.driver ? fullName(truck.driver) : t("noDriver")}
        </span>
        <IdleBadge truck={truck} now={now} className="self-start" />
      </div>
      {/* Trip frames */}
      <div data-calendar-truck={truck.id} className={cn("relative", dropCls)} style={{
          gridColumn: `2 / span ${span}`,
          height: lanes * LANE_H,
          backgroundImage: cells.length ? dayStripes(cells[0].date, span) : undefined,
        }}>
        {bars.map(({ bar, x0, x1, lane }) => (
          <TripHeader
            key={bar.trip.id}
            bar={bar}
            x0={x0}
            x1={x1}
            lane={lane}
            truckCol={truckCol}
            span={span}
            dim={dim(bar.trip.id)}
            onHover={(on) => setFocus(on ? bar.trip.id : null)}
            onOpen={() => onOpenTask(bar.trip.id)}
            dragging={draggedId === bar.trip.id && !previewing}
            onDrag={bar.trip.status === "DELIVERED" ? undefined : (e) => onTripDrag(bar.trip, e)}
          />
        ))}
      </div>
      {/* Days */}
      {cells.map((cell, i) => (
        <DayCell
          key={cell.date}
          truckId={truck.id}
          dropCls={dropCls}
          cell={cell}
          first={!!cell.bar && (i === cell.bar.start && !cell.bar.cutStart)}
          last={!!cell.bar && (i === cell.bar.end && !cell.bar.cutEnd)}
          canPlan={canPlan}
          dim={dim}
          onFocus={setFocus}
          onOpen={() => canPlan && onOpenPlan(cell.date)}
          onDeleteDraft={canPlan ? () => onDeleteDraft(cell.date) : undefined}
        />
      ))}
    </>
  );
}

function TripHeader({
  bar,
  x0,
  x1,
  lane,
  truckCol,
  span,
  dim,
  onHover,
  onOpen,
  dragging,
  onDrag,
}: {
  bar: CalendarBar;
  /** From–to in days (halves on a day shared with a neighbour) and the lane. */
  x0: number;
  x1: number;
  lane: number;
  truckCol: number;
  span: number;
  dim: string | false;
  /** The pointer came or went. Not keyboard focus: that stays on a trip after its window closes. */
  onHover: (on: boolean) => void;
  onOpen: () => void;
  dragging: boolean;
  /** Starts a drag to another truck or date; none = a finished trip stays where it was. */
  onDrag?: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const t = useTranslations("planner.calendar");
  const tStatus = useTranslations("common.tripStatus");
  const queued = isQueued(bar.trip);
  const pct = tripProgress(bar.trip);
  return (
    <button
      type="button"
      onClick={onOpen}
      onPointerDown={
        onDrag &&
        ((e) => {
          // Not the calendar's own drag-to-scroll.
          e.stopPropagation();
          onDrag(e);
        })
      }
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      title={`${bar.trip.title}${bar.trip.orderNumber ? ` · № ${bar.trip.orderNumber}` : ""} · ${tStatus(bar.trip.status)}`}
      className={cn(
        TONES[bar.tone],
        // overflow-clip, not hidden: the title can stay sticky while scrolling.
        "absolute flex flex-col justify-between overflow-clip border-[1.5px] border-b-0 border-(--tc) bg-(--tt) px-2 pt-1 text-left transition-opacity",
        lane === 0 ? "rounded-t-[10px]" : "rounded-[10px] border-b-[1.5px]",
        queued && "border-dashed",
        bar.cutStart && "rounded-tl-none border-l-0",
        bar.cutEnd && "rounded-tr-none border-r-0",
        onDrag && "cursor-grab",
        dim,
        dragging && "opacity-40",
      )}
      style={{
        left: `calc(${(x0 / span) * 100}% + 2px)`,
        width: `calc(${((x1 - x0) / span) * 100}% - 4px)`,
        top: lane * LANE_H + 6,
        height: LANE_H - (lane === 0 ? 5 : 8),
      }}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-xs whitespace-nowrap">
        {/* Stays next to the truck column while a long trip scrolls by. */}
        <span className="sticky flex min-w-0 items-center gap-1.5" style={{ left: truckCol + 8 }}>
          <b className="truncate font-semibold">{bar.trip.title}</b>
          {bar.trip.orderNumber && <em className="truncate text-muted-foreground not-italic">№ {bar.trip.orderNumber}</em>}
        </span>
        <strong className={cn("ml-auto tabular-nums", queued ? "font-medium text-muted-foreground" : "text-(--tc)")}>
          {queued ? t("queued") : `${pct}%`}
        </strong>
      </span>
      <span className="relative mb-1 h-1 rounded-full bg-[color-mix(in_oklab,var(--tc)_18%,transparent)]">
        {!queued && <i className="absolute inset-y-0 left-0 rounded-full bg-(--tc)" style={{ width: `${pct}%` }} />}
      </span>
    </button>
  );
}

function DayCell({
  truckId,
  dropCls,
  cell,
  first,
  last,
  canPlan,
  dim: dimOf,
  onFocus,
  onOpen,
  onDeleteDraft,
}: {
  truckId: string;
  dropCls: string | false;
  cell: CalendarCell;
  first: boolean;
  last: boolean;
  canPlan: boolean;
  dim: (tripId: string | undefined) => string | false;
  onFocus: (tripId: string | null) => void;
  onOpen: () => void;
  onDeleteDraft?: () => void;
}) {
  const t = useTranslations("planner.calendar");
  const { next } = cell;
  // On a shared day each trip frames and colours its own half instead.
  const bar = next ? null : cell.bar;
  const dim = next ? dimOf(cell.bar?.trip.id) && dimOf(next.trip.id) : dimOf(bar?.trip.id);
  const free = !cell.bar && cell.chips.length === 0;
  const shade = isShaded(cell.date) ? `linear-gradient(${SHADE}, ${SHADE})` : undefined;
  return (
    <div
      data-calendar-truck={truckId}
      role={canPlan ? "button" : undefined}
      tabIndex={canPlan ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      onMouseEnter={() => onFocus(cell.bar?.trip.id ?? null)}
      onMouseLeave={() => onFocus(null)}
      className={cn(
        "relative isolate flex min-h-16 min-w-0 flex-col gap-0.5 border-r border-b p-1 transition-opacity last:border-r-0",
        canPlan && "cursor-pointer hover:bg-accent/40",
        bar && [TONES[bar.tone], "border-b-[1.5px] border-b-(--tc) bg-(--tt)"],
        bar && first && "shadow-[inset_1.5px_0_0_var(--tc)]",
        bar && last && "shadow-[inset_-1.5px_0_0_var(--tc)]",
        bar && first && last && "shadow-[inset_1.5px_0_0_var(--tc),inset_-1.5px_0_0_var(--tc)]",
        dim,
        dropCls,
      )}
      style={
        shade
          ? { backgroundImage: `${shade}${free ? `, ${HATCH}` : ""}` }
          : free
            ? { backgroundImage: HATCH }
            : undefined
      }
    >
      {next &&
        [cell.bar!, next].map((half, i) => (
          <span
            key={half.trip.id}
            aria-hidden="true"
            onMouseEnter={() => onFocus(half.trip.id)}
            className={cn(
              TONES[half.tone],
              "absolute inset-y-0 -z-10 w-1/2 border-b-[1.5px] border-(--tc) bg-(--tt) transition-opacity",
              i === 0 ? "left-0" : "right-0 border-l-[1.5px]",
              i === 0 && first && "shadow-[inset_1.5px_0_0_var(--tc)]",
              i === 1 && next.end === next.start && !next.cutEnd && "shadow-[inset_-1.5px_0_0_var(--tc)]",
              dimOf(half.trip.id),
            )}
            style={{ backgroundImage: shade }}
          />
        ))}
      {next ? (
        // Each trip's stops in its own half, the place only: the time is in the tooltip.
        <div className="grid grid-cols-2 gap-x-1.5">
          {[cell.bar!, next].map((half) => (
            <div
              key={half.trip.id}
              onMouseEnter={() => onFocus(half.trip.id)}
              className={cn("flex min-w-0 flex-col gap-0.5 transition-opacity", dimOf(half.trip.id))}
            >
              {cell.chips
                .filter((chip) => chip.tripId === half.trip.id)
                .map((chip) => (
                  <StopChip key={chip.stopId} chip={chip} placeOnly />
                ))}
            </div>
          ))}
        </div>
      ) : (
        cell.chips.map((chip) => <StopChip key={chip.stopId} chip={chip} />)
      )}
      {cell.transit && (
        <span className="truncate rounded bg-muted px-1 text-xs text-muted-foreground">→ {t("transit")}</span>
      )}
      {cell.plan === "sent" ? (
        <span className={cn("text-xs text-green-700 dark:text-green-400", next && "w-1/2 pr-1")}>✓ {t("planSent")}</span>
      ) : cell.plan === "draft" ? (
        <span className={cn("flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400", next && "w-1/2 pr-1")}>
          <span className="truncate">◷ {t("planDraft")}</span>
          {onDeleteDraft && (
            <button
              type="button"
              title={t("deleteDraft")}
              aria-label={t("deleteDraft")}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteDraft();
              }}
              // The cell itself opens the plan on Enter / Space.
              onKeyDown={(e) => e.stopPropagation()}
              className="ml-auto shrink-0 rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </span>
      ) : cell.bar && canPlan ? (
        <span className="text-xs text-primary">+ {t("planAdd")}</span>
      ) : null}
      {cell.memo && <MemoMark memo={cell.memo} className={cn(next && "w-[calc(50%-2px)]")} />}
    </div>
  );
}

function StopChip({ chip, placeOnly }: { chip: CalendarChip; placeOnly?: boolean }) {
  const t = useTranslations("planner.calendar.legend");
  const text = `${chip.place}${chip.time ? ` · ${chip.time}` : ""}`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn("flex min-w-0 gap-1 text-xs", placeOnly ? "items-start" : "items-center")}
          // Touch: the first tap shows the address instead of opening the plan.
          onPointerDown={(e) => e.pointerType === "touch" && e.stopPropagation()}
        >
          <StopDot kind={chip.kind} />
          <span className="sr-only">{t(chip.kind)}</span>
          <span className={placeOnly ? "-mr-1 line-clamp-2 min-w-0 tracking-tight break-words" : "truncate"}>{placeOnly ? chip.place : text}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72">
        <span className="block font-semibold first-letter:uppercase">{t(chip.kind)}</span>
        {chip.address || text}
        {chip.time && ` · ${chip.time}`}
      </TooltipContent>
    </Tooltip>
  );
}

function Legend() {
  const t = useTranslations("planner.calendar");
  return (
    <div className="ml-auto hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground xl:flex">
      {(["loading", "customs", "waypoint", "unloading"] as const).map((kind) => (
        <span key={kind} className="flex items-center gap-1">
          <StopDot kind={kind} />
          {t(`legend.${kind}`)}
        </span>
      ))}
      <span className="rounded bg-muted px-1">→ {t("transit")}</span>
    </div>
  );
}
