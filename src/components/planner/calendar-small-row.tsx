"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { format, parseISO } from "date-fns";
import { cn } from "@/lib/utils";
import { fullName } from "@/lib/format";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { LicensePlate } from "@/components/license-plate";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { IdleBadge } from "@/components/planner/idle-badge";
import { MemoMark } from "@/components/planner/truck-memo";
import type { BoardTruck } from "@/lib/planner";
import {
  barStops,
  isQueued,
  tripProgress,
  type BarStop,
  type CalendarCell,
  type CalendarTrip,
  type PackedBar,
} from "@/lib/planner-calendar";
import {
  dayStripes,
  rowDropClass,
  StopDot,
  TONES,
  truckDropClass,
  weekendStripes,
  type RowDrop,
} from "@/components/planner/calendar-parts";

export type SmallView = "compact" | "overview";

/** Lane and bar heights (px). */
const SIZE = { compact: { lane: 36, bar: 28 }, overview: { lane: 28, bar: 22 } } as const;

/**
 * One truck as a single low row: "compact" bars carry the trip's title and
 * progress, "overview" bars only its progress and stops as icons. A bar opens
 * the trip's task; everything else is in its tooltip.
 */
export function SmallTruckRow({
  view,
  truckCol,
  truck,
  now,
  bars,
  lanes,
  days,
  dim,
  setFocus,
  onOpenTask,
  cells,
  onOpenPlan,
  draggedId,
  previewing,
  drop,
  onTripDrag,
}: {
  view: SmallView;
  /** Width of the sticky truck column (px). */
  truckCol: number;
  truck: BoardTruck;
  now: string;
  bars: PackedBar[];
  lanes: number;
  days: string[];
  dim: (tripId: string | undefined) => string | false;
  setFocus: (id: string | null) => void;
  onOpenTask: (tripId: string) => void;
  /** The days, for the notes on them. */
  cells: CalendarCell[];
  onOpenPlan: (date: string) => void;
  draggedId: string | undefined;
  /** The dragged trip is shown at its new dates. */
  previewing: boolean;
  drop: RowDrop;
  onTripDrag: (trip: CalendarTrip, e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const t = useTranslations("planner");
  const driver = truck.driver ? fullName(truck.driver) : t("noDriver");
  return (
    <>
      <div
        data-calendar-truck={truck.id}
        title={`${truck.plate} · ${driver}`}
        className={cn(
          "sticky left-0 z-10 flex min-w-0 items-center gap-2 border-r border-b bg-background px-2.5",
          truckDropClass(drop),
        )}
      >
        {view === "compact" ? (
          <>
            <LicensePlate plate={truck.plate} className="shrink-0" />
            <span className="truncate text-xs text-muted-foreground">{driver}</span>
          </>
        ) : (
          <b className="truncate text-xs font-semibold">{truck.plate}</b>
        )}
        <IdleBadge truck={truck} now={now} iconOnly className="ml-auto" />
      </div>
      <div
        data-calendar-truck={truck.id}
        className={cn("relative border-b", rowDropClass(drop))}
        style={{
          gridColumn: `2 / span ${days.length}`,
          height: lanes * SIZE[view].lane + 1,
          backgroundImage: `${view === "overview" ? `${weekendStripes(days)}, ` : ""}${dayStripes(days[0], days.length)}`,
        }}
      >
        {bars.map((p) => (
          <SmallBar
            key={p.bar.trip.id}
            view={view}
            truckCol={truckCol}
            packed={p}
            days={days}
            dim={dim(p.bar.trip.id)}
            dragging={draggedId === p.bar.trip.id && !previewing}
            quiet={!!draggedId}
            onHover={(on) => setFocus(on ? p.bar.trip.id : null)}
            onOpen={() => onOpenTask(p.bar.trip.id)}
            onDrag={p.bar.trip.status === "DELIVERED" ? undefined : (e) => onTripDrag(p.bar.trip, e)}
          />
        ))}
        {/* My notes, in the corner of their day. */}
        {cells.map(
          (cell, i) =>
            cell.memo && (
              <button
                key={cell.date}
                type="button"
                onClick={() => onOpenPlan(cell.date)}
                className="absolute top-0.5 z-[1] -translate-x-full"
                style={{ left: `calc(${((i + 1) / days.length) * 100}% - 2px)` }}
              >
                <MemoMark memo={cell.memo} iconOnly />
              </button>
            ),
        )}
      </div>
    </>
  );
}

function SmallBar({
  view,
  truckCol,
  packed,
  days,
  dim,
  dragging,
  quiet,
  onHover,
  onOpen,
  onDrag,
}: {
  view: SmallView;
  truckCol: number;
  packed: PackedBar;
  days: string[];
  dim: string | false;
  dragging: boolean;
  /** Some trip is being dragged: no tooltips over the rows. */
  quiet: boolean;
  /** The pointer came or went. Not keyboard focus: that stays on a trip after its window closes. */
  onHover: (on: boolean) => void;
  onOpen: () => void;
  onDrag?: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const t = useTranslations("planner.calendar");
  const { bar, x0, x1, lane } = packed;
  const { trip } = bar;
  const queued = isQueued(trip);
  const pct = tripProgress(trip);
  const stops = barStops(packed, days);
  const { lane: laneH, bar: barH } = SIZE[view];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={`${trip.title} · ${queued ? t("queued") : `${pct}%`}`}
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
          className={cn(
            TONES[bar.tone],
            // overflow-clip, not hidden: the title can stay sticky while scrolling.
            "absolute overflow-clip rounded-md border-[1.5px] border-(--tc) bg-(--tt) text-left transition-opacity",
            queued && "border-dashed",
            bar.cutStart && "rounded-l-none border-l-0",
            bar.cutEnd && "rounded-r-none border-r-0",
            onDrag && "cursor-grab",
            dim,
            dragging && "opacity-40",
          )}
          style={{
            left: `calc(${(x0 / days.length) * 100}% + 1px)`,
            width: `calc(${((x1 - x0) / days.length) * 100}% - 2px)`,
            top: lane * laneH + (laneH - barH) / 2,
            height: barH,
          }}
        >
          {view === "compact" ? (
            <>
              <span className="flex h-full min-w-0 items-center gap-1.5 px-2 pb-0.5 text-xs whitespace-nowrap">
                {/* Stays next to the truck column while a long trip scrolls by. */}
                <span className="sticky flex min-w-0 items-center gap-1.5" style={{ left: truckCol + 8 }}>
                  <b className="truncate font-semibold">{trip.title}</b>
                  {trip.orderNumber && (
                    <em className="truncate text-muted-foreground not-italic">№ {trip.orderNumber}</em>
                  )}
                </span>
                <strong className={cn("ml-auto tabular-nums", queued ? "font-medium text-muted-foreground" : "text-(--tc)")}>
                  {queued ? t("queued") : `${pct}%`}
                </strong>
              </span>
              {!queued && <i className="absolute bottom-0 left-0 h-[3px] bg-(--tc)" style={{ width: `${pct}%` }} />}
            </>
          ) : (
            <>
              {!queued && (
                <i
                  className="absolute inset-y-0 left-0 bg-[color-mix(in_oklab,var(--tc)_45%,transparent)]"
                  style={{ width: `${pct}%` }}
                />
              )}
              {stops.map((s) => (
                <span
                  key={s.id}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-background"
                  style={{ left: `${((s.x - x0) / (x1 - x0)) * 100}%` }}
                >
                  <StopDot kind={s.kind} />
                </span>
              ))}
            </>
          )}
        </button>
      </TooltipTrigger>
      {!quiet && (
        <TooltipContent className="max-w-80">
          <TripSummary trip={trip} pct={queued ? null : pct} stops={stops} />
        </TooltipContent>
      )}
    </Tooltip>
  );
}

function TripSummary({ trip, pct, stops }: { trip: CalendarTrip; pct: number | null; stops: BarStop[] }) {
  const t = useTranslations("planner.calendar");
  const tStatus = useTranslations("common.tripStatus");
  const locale = dateFnsLocale(useLocale());
  return (
    <span className="flex flex-col gap-1">
      <span className="font-semibold">
        {trip.title}
        {trip.orderNumber && ` · № ${trip.orderNumber}`}
      </span>
      <span>
        {tStatus(trip.status)} · {pct === null ? t("queued") : `${pct}%`}
      </span>
      {stops.map((s) => (
        <span key={s.id} className="flex items-center gap-1.5">
          <StopDot kind={s.kind} />
          <span className="sr-only">{t(`legend.${s.kind}`)}</span>
          {format(parseISO(s.date), "EEEEEE dd.MM", { locale })}
          {s.time && ` ${s.time}`} · {s.place}
        </span>
      ))}
    </span>
  );
}
