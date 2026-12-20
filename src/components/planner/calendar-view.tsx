"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { fullName } from "@/lib/format";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { LicensePlate } from "@/components/license-plate";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePlannerCalendar } from "@/hooks/use-planner";
import type { BoardScope, BoardTruck } from "@/lib/planner";
import {
  addDays,
  calendarDays,
  calendarRow,
  isQueued,
  tripProgress,
  weekStart,
  type CalendarBar,
  type CalendarCell,
  type CalendarChip,
} from "@/lib/planner-calendar";

type Span = "queue" | 7 | 14;

/** Width of the sticky truck column (px), the scroll distance that counts as "at the edge", the most days loaded at once. */
const TRUCK_COL = 170;
const EDGE = 60;
const MAX_DAYS = 126;

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** Trip colours: frame (--tc) and tint (--tt), light and dark. */
const TONES = [
  "[--tc:var(--color-blue-600)] [--tt:var(--color-blue-50)] dark:[--tc:var(--color-blue-400)] dark:[--tt:color-mix(in_oklab,var(--color-blue-500)_14%,transparent)]",
  "[--tc:var(--color-violet-600)] [--tt:var(--color-violet-50)] dark:[--tc:var(--color-violet-400)] dark:[--tt:color-mix(in_oklab,var(--color-violet-500)_14%,transparent)]",
  "[--tc:var(--color-teal-600)] [--tt:var(--color-teal-50)] dark:[--tc:var(--color-teal-400)] dark:[--tt:color-mix(in_oklab,var(--color-teal-500)_14%,transparent)]",
  "[--tc:var(--color-pink-600)] [--tt:var(--color-pink-50)] dark:[--tc:var(--color-pink-400)] dark:[--tt:color-mix(in_oklab,var(--color-pink-500)_14%,transparent)]",
];

const CHIP: Record<string, { cls: string; key: "L" | "M" | "U" }> = {
  LOADING: { cls: "bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300", key: "L" },
  WAYPOINT: { cls: "bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300", key: "M" },
  UNLOADING: { cls: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300", key: "U" },
};

const LANE_H = 40;

/**
 * The calendar plan: the board's trucks as rows, days as columns. Each trip
 * is one coloured frame across its days (title, order №, progress); the day
 * cells show its loading / customs / unloading stops and the day plan.
 * A cell opens the day plan for that date, a trip header its task.
 */
export function CalendarView({
  trucks,
  scope,
  today,
  canPlan,
  onOpenPlan,
  onOpenTask,
}: {
  trucks: BoardTruck[];
  scope: BoardScope;
  /** "YYYY-MM-DD", the board's wall clock. */
  today: string;
  canPlan: (truck: BoardTruck) => boolean;
  onOpenPlan: (truck: BoardTruck, date: string) => void;
  onOpenTask: (truck: BoardTruck) => void;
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
  const { data, isLoading, isFetching } = usePlannerCalendar(scope, from, range.days);
  // The queue range comes from the server; a week until it answers.
  const count = range.days ?? (data && data.from === from ? daysBetween(data.from, data.to) + 1 : 7);
  const days = useMemo(() => calendarDays(from, count), [from, count]);
  const rows = useMemo(
    () => trucks.map((truck) => ({ truck, row: calendarRow(truck.id, days, data?.trips ?? [], data?.plans ?? []) })),
    [trucks, days, data],
  );

  const dayWidth = count <= 7 ? 120 : 92;
  const cols = `minmax(150px,170px) repeat(${count}, minmax(${dayWidth}px, 1fr))`;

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
    const left = el.scrollLeft + TRUCK_COL;
    const right = el.scrollLeft + el.clientWidth;
    const seen = headers().filter((h) => h.offsetLeft + h.offsetWidth > left + 4 && h.offsetLeft < right - 4);
    return seen.length ? { first: seen[0], last: seen[seen.length - 1] } : null;
  }, []);
  const updateVisible = useCallback(() => {
    const m = measure();
    setVisible(m ? { first: m.first.dataset.day!, last: m.last.dataset.day! } : null);
  }, [measure]);

  /** Load one more week before / after, keeping what's on screen in place. */
  const extend = useCallback(
    (side: "before" | "after") => {
      if (extending.current) return;
      const m = measure();
      const el = scroller.current;
      if (m && el) keep.current = { day: m.first.dataset.day!, offset: m.first.offsetLeft - el.scrollLeft };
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
    [count, measure],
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
  }, [from, count, isLoading, updateVisible]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    updateVisible();
    if (el.scrollLeft < EDGE) extend("before");
    else if (el.scrollLeft + el.clientWidth > el.scrollWidth - EDGE) extend("after");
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

  const reset = (p: Span) => {
    setPreset(p);
    keep.current = "start";
    setRange({ from: weekStart(today), days: p === "queue" ? null : p });
  };

  const shown = visible ?? { first: from, last: days[days.length - 1] };
  const rangeLabel = `${format(parseISO(shown.first), "d MMM", { locale })} – ${format(parseISO(shown.last), "d MMM yyyy", { locale })}`;
  const dim = (tripId: string | undefined) => focus !== null && tripId !== focus && "opacity-35";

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
          onClick={() => reset(preset)}
          className="rounded-md border px-3 py-1 text-sm hover:bg-accent"
        >
          {t("today")}
        </button>
        <div role="group" aria-label={t("span")} className="flex rounded-lg border bg-muted p-0.5">
          {(["queue", 7, 14] as const).map((n) => (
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
          // No side padding here: the sticky truck column has to sit at the very edge.
          className="relative min-h-0 flex-1 overflow-auto pb-4"
          onMouseLeave={() => setFocus(null)}
        >
          <div
            // overflow-clip, not hidden: sticky header and truck column stay live.
            className="mx-4 grid overflow-clip rounded-xl border text-sm"
            style={{ gridTemplateColumns: cols, minWidth: 170 + count * dayWidth }}
          >
            {/* Header */}
            <div className="sticky top-0 left-0 z-30 border-r border-b bg-muted" />
            {days.map((d) => (
              <div
                key={d}
                data-day={d}
                className={cn(
                  "sticky top-0 z-20 border-r border-b bg-muted px-2 py-1.5 text-center text-xs text-muted-foreground last:border-r-0",
                  d === today && "bg-[color-mix(in_oklab,var(--color-primary)_12%,var(--color-muted))] font-semibold text-primary",
                )}
              >
                <span className="capitalize">{format(parseISO(d), "EEEEEE dd.MM", { locale })}</span>
                {d === today && <span className="block">{t("todayMark")}</span>}
              </div>
            ))}

            {rows.map(({ truck, row }) => (
              <TruckRow
                key={truck.id}
                truck={truck}
                bars={row.bars}
                lanes={row.lanes}
                cells={row.cells}
                span={count}
                today={today}
                canPlan={canPlan(truck)}
                dim={dim}
                setFocus={setFocus}
                onOpenPlan={(date) => onOpenPlan(truck, date)}
                onOpenTask={() => onOpenTask(truck)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function TruckRow({
  truck,
  bars,
  lanes,
  cells,
  span,
  today,
  canPlan,
  dim,
  setFocus,
  onOpenPlan,
  onOpenTask,
}: {
  truck: BoardTruck;
  bars: CalendarBar[];
  lanes: number;
  cells: CalendarCell[];
  span: number;
  today: string;
  canPlan: boolean;
  dim: (tripId: string | undefined) => string | false;
  setFocus: (id: string | null) => void;
  onOpenPlan: (date: string) => void;
  onOpenTask: () => void;
}) {
  const t = useTranslations("planner");
  return (
    <>
      <div className="sticky left-0 z-10 row-span-2 flex flex-col justify-center gap-1 border-r border-b bg-background px-2.5 py-2">
        <LicensePlate plate={truck.plate} className="self-start" />
        <span className="truncate text-xs text-muted-foreground">
          {truck.driver ? fullName(truck.driver) : t("noDriver")}
        </span>
      </div>
      {/* Trip frames */}
      <div className="relative" style={{ gridColumn: `2 / span ${span}`, height: lanes * LANE_H }}>
        {bars.map((bar) => (
          <TripHeader
            key={bar.trip.id}
            bar={bar}
            span={span}
            dim={dim(bar.trip.id)}
            onFocus={() => setFocus(bar.trip.id)}
            onOpen={onOpenTask}
          />
        ))}
      </div>
      {/* Days */}
      {cells.map((cell, i) => (
        <DayCell
          key={cell.date}
          cell={cell}
          first={!!cell.bar && (i === cell.bar.start && !cell.bar.cutStart)}
          last={!!cell.bar && (i === cell.bar.end && !cell.bar.cutEnd)}
          today={cell.date === today}
          canPlan={canPlan}
          dim={dim(cell.bar?.trip.id)}
          onFocus={() => setFocus(cell.bar?.trip.id ?? null)}
          onOpen={() => canPlan && onOpenPlan(cell.date)}
        />
      ))}
    </>
  );
}

function TripHeader({
  bar,
  span,
  dim,
  onFocus,
  onOpen,
}: {
  bar: CalendarBar;
  span: number;
  dim: string | false;
  onFocus: () => void;
  onOpen: () => void;
}) {
  const t = useTranslations("planner.calendar");
  const tStatus = useTranslations("common.tripStatus");
  const queued = isQueued(bar.trip);
  const pct = tripProgress(bar.trip);
  const width = bar.end - bar.start + 1;
  return (
    <button
      type="button"
      onClick={onOpen}
      onMouseEnter={onFocus}
      onFocus={onFocus}
      title={`${bar.trip.title}${bar.trip.orderNumber ? ` · № ${bar.trip.orderNumber}` : ""} · ${tStatus(bar.trip.status)}`}
      className={cn(
        TONES[bar.tone],
        // overflow-clip, not hidden: the title can stay sticky while scrolling.
        "absolute flex flex-col justify-between overflow-clip border-[1.5px] border-b-0 border-(--tc) bg-(--tt) px-2 pt-1 text-left transition-opacity",
        bar.lane === 0 ? "rounded-t-[10px]" : "rounded-[10px] border-b-[1.5px]",
        queued && "border-dashed",
        bar.cutStart && "rounded-tl-none border-l-0",
        bar.cutEnd && "rounded-tr-none border-r-0",
        dim,
      )}
      style={{
        left: `calc(${(bar.start / span) * 100}% + 2px)`,
        width: `calc(${(width / span) * 100}% - 4px)`,
        top: bar.lane * LANE_H + 6,
        height: LANE_H - (bar.lane === 0 ? 5 : 8),
      }}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-xs whitespace-nowrap">
        {/* Stays next to the truck column while a long trip scrolls by. */}
        <span className="sticky flex min-w-0 items-center gap-1.5" style={{ left: TRUCK_COL + 8 }}>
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
  cell,
  first,
  last,
  today,
  canPlan,
  dim,
  onFocus,
  onOpen,
}: {
  cell: CalendarCell;
  first: boolean;
  last: boolean;
  today: boolean;
  canPlan: boolean;
  dim: string | false;
  onFocus: () => void;
  onOpen: () => void;
}) {
  const t = useTranslations("planner.calendar");
  const bar = cell.bar;
  const free = !bar && cell.chips.length === 0;
  return (
    <div
      role={canPlan ? "button" : undefined}
      tabIndex={canPlan ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      onMouseEnter={onFocus}
      className={cn(
        "flex min-h-16 min-w-0 flex-col gap-0.5 border-r border-b p-1 transition-opacity last:border-r-0",
        canPlan && "cursor-pointer hover:bg-accent/40",
        bar && [TONES[bar.tone], "border-b-[1.5px] border-b-(--tc) bg-(--tt)"],
        bar && first && "shadow-[inset_1.5px_0_0_var(--tc)]",
        bar && last && "shadow-[inset_-1.5px_0_0_var(--tc)]",
        bar && first && last && "shadow-[inset_1.5px_0_0_var(--tc),inset_-1.5px_0_0_var(--tc)]",
        free && "bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--color-muted)_6px_12px)]",
        today && !bar && "bg-primary/5",
        dim,
      )}
    >
      {cell.chips.map((chip) => (
        <StopChip key={chip.stopId} chip={chip} />
      ))}
      {cell.transit && (
        <span className="truncate rounded bg-muted px-1 text-xs text-muted-foreground">→ {t("transit")}</span>
      )}
      {cell.plan === "sent" ? (
        <span className="text-xs text-green-700 dark:text-green-400">✓ {t("planSent")}</span>
      ) : cell.plan === "draft" ? (
        <span className="text-xs text-amber-700 dark:text-amber-400">◷ {t("planDraft")}</span>
      ) : bar && canPlan ? (
        <span className="text-xs text-primary">+ {t("planAdd")}</span>
      ) : null}
    </div>
  );
}

function StopChip({ chip }: { chip: CalendarChip }) {
  const t = useTranslations("planner.calendar.stop");
  const style = CHIP[chip.type];
  const text = `${t(style.key)} ${chip.place}${chip.time ? ` · ${chip.time}` : ""}`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn("truncate rounded px-1 text-xs", style.cls)}
          // Touch: the first tap shows the address instead of opening the plan.
          onPointerDown={(e) => e.pointerType === "touch" && e.stopPropagation()}
        >
          {text}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72">
        {chip.address || text}
        {chip.time && ` · ${chip.time}`}
      </TooltipContent>
    </Tooltip>
  );
}

function Legend() {
  const t = useTranslations("planner.calendar");
  return (
    <div className="ml-auto hidden flex-wrap items-center gap-2 text-xs text-muted-foreground xl:flex">
      <span className={cn("rounded px-1", CHIP.LOADING.cls)}>{t("stop.L")} {t("legend.loading")}</span>
      <span className={cn("rounded px-1", CHIP.WAYPOINT.cls)}>{t("stop.M")} {t("legend.customs")}</span>
      <span className={cn("rounded px-1", CHIP.UNLOADING.cls)}>{t("stop.U")} {t("legend.unloading")}</span>
      <span className="rounded bg-muted px-1">→ {t("transit")}</span>
    </div>
  );
}
