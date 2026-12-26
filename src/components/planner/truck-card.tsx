"use client";

import { useLocale, useTranslations } from "next-intl";
import { format, parseISO } from "date-fns";
import { CalendarCheck, CalendarClock, Check, ChevronDown, FileText, MessageSquare, Mic, Plus, Square, SquareCheck, UserRound } from "lucide-react";
import type { PointerEvent } from "react";
import { cn } from "@/lib/utils";
import { fullName } from "@/lib/format";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { REPAIR_BADGE_CLASS, TRIP_STATUS_CLASS } from "@/lib/status-tone";
import { REPAIR_ROW_CLASS, RepairIcon } from "@/components/truck-status-badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TripStatus } from "@/hooks/use-trips";
import { LicensePlate } from "@/components/license-plate";
import { OnlineDot } from "@/components/online-dot";
import { IdleBadge } from "@/components/planner/idle-badge";
import { idleHours, relativeDay, windowText, type BoardStop, type BoardTruck } from "@/lib/planner";
import { hasStopName, stopLabel, stopTextClass } from "@/lib/stop-types";

/** "сьогодні 08:00–10:00", "пт 20.12 08:00" … for a stop's window. */
function useWhen(now: string) {
  const t = useTranslations("planner");
  const locale = dateFnsLocale(useLocale());
  return (date: string | null, time = "") => {
    if (!date) return time;
    const rel = relativeDay(date, now);
    const day = rel ? t(`day.${rel}`) : format(parseISO(date), "EEEEEE dd.MM", { locale });
    return time ? `${day} ${time}` : day;
  };
}

function StopLine({ stop, now }: { stop: BoardStop; now: string }) {
  const tStop = useTranslations("common.stopType");
  const when = useWhen(now);
  const place = hasStopName(stop.type) && stop.type !== "PARKING" ? null : stop.address;
  return (
    <span className="text-xs text-muted-foreground line-clamp-2">
      <span className={cn("font-medium", stopTextClass(stop.type))}>
        {stopLabel(stop, (tp) => tStop(tp))}
      </span>{" "}
      · {when(stop.windowDate, windowText(stop))}
      {place ? ` · ${place}` : ""}
    </span>
  );
}

/** The statuses a dispatcher can pick from the card badge, in trip order. */
const TRIP_FLOW: TripStatus[] = ["ASSIGNED", "ACCEPTED", "ON_WAY", "ON_SITE", "LOADED", "DELIVERED"];

export function TruckCard({
  accent,
  truck,
  now,
  unread,
  selected,
  dragging = false,
  dropTarget = false,
  onOpen,
  onNewTask,
  onDayPlan,
  onPointerDown,
  onStatus,
  onRepair,
  managerName,
}: {
  /** Background class of the column's colour, for the stripe on the left. */
  accent?: string;
  truck: BoardTruck;
  now: string;
  unread: number;
  selected: boolean;
  dragging?: boolean;
  /** A dragged card is over this one: dropping moves its trip here. */
  dropTarget?: boolean;
  onOpen: () => void;
  /** Idle truck: open the new-task form (same as dropping it on Planned). */
  onNewTask?: () => void;
  /** Open the day plan (parking, pause, arrival…); without a driver it is only saved. */
  onDayPlan?: () => void;
  /** Starts a drag (pointer-based, see useBoardDrag). */
  onPointerDown?: (e: PointerEvent<HTMLElement>) => void;
  /** Pick the trip's status from the badge (the page confirms it). */
  onStatus?: (status: TripStatus) => void;
  /** Mark under repair / back in work, in the same menu. */
  onRepair?: (on: boolean) => void;
  /** Several managers' trucks on the board: whose this one is. */
  managerName?: string;
}) {
  const t = useTranslations("planner");
  const tStatus = useTranslations("common.tripStatus");
  const tTruck = useTranslations("common.truckStatus");
  const locale = dateFnsLocale(useLocale());
  const when = useWhen(now);
  const status = truck.trip?.status ?? "NONE";
  const msg = truck.lastMessage;
  const msgTime = msg
    ? relativeDay(msg.createdAt.slice(0, 10), now) === "today"
      ? format(parseISO(msg.createdAt), "HH:mm", { locale })
      : format(parseISO(msg.createdAt), "dd.MM", { locale })
    : "";
  // Free and idle for 2 h or more (not in repair): the card asks for attention.
  const idle = idleHours(truck, now) !== null;
  const idleRepair = truck.repair && !truck.trip;
  const MsgIcon = msg?.kind === "voice" ? Mic : msg?.kind === "file" ? FileText : MessageSquare;

  return (
    <div
      onPointerDown={onPointerDown}
      data-board-truck={truck.id}
      className={cn(
        "relative overflow-hidden rounded-xl border bg-card shadow-sm transition-[border-color,opacity,box-shadow] hover:border-primary/50 hover:shadow-md",
        onPointerDown && "cursor-grab",
        selected && "border-primary ring-2 ring-primary/15",
        truck.trip?.late && !selected && "border-red-500/50",
        idleRepair && REPAIR_ROW_CLASS,
        idle && !selected && "border-amber-500/60 bg-amber-50 dark:bg-amber-950/30",
        dragging && "opacity-40",
        dropTarget && "border-primary bg-primary/5 ring-2 ring-primary/60",
      )}
    >
    {accent && (
      <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-1", truck.repair ? "bg-red-500" : accent)} />
    )}
    {/* A div, not a <button>: browsers won't start a drag from a button. */}
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className="w-full text-left rounded-xl p-3 flex flex-col gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
        <LicensePlate plate={truck.plate} className="min-w-0" />
        {truck.trip && onStatus ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {/* a span, not a <button>: the card body is the button */}
              <span
                role="button"
                tabIndex={0}
                data-no-drag
                aria-label={t("changeStatus")}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className={cn(
                  "ml-auto inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold hover:opacity-80",
                  TRIP_STATUS_CLASS[status],
                )}
              >
                {tStatus(status)}
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuLabel className="text-xs">{t("changeStatus")}</DropdownMenuLabel>
              {TRIP_FLOW.map((s) => (
                <DropdownMenuItem key={s} disabled={s === status} onSelect={() => onStatus(s)}>
                  <span className={cn("h-2 w-2 rounded-full border", TRIP_STATUS_CLASS[s])} aria-hidden="true" />
                  {tStatus(s)}
                  {s === status && <Check className="ml-auto h-3.5 w-3.5" aria-hidden="true" />}
                </DropdownMenuItem>
              ))}
              {onRepair && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => onRepair(!truck.repair)}
                    className="text-red-600 focus:text-red-700 dark:text-red-400"
                  >
                    <RepairIcon className="h-4 w-4" />
                    {tTruck("REPAIR")}
                    {truck.repair ? <SquareCheck className="ml-auto h-4 w-4" /> : <Square className="ml-auto h-4 w-4" />}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span
            className={cn(
              "ml-auto shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold",
              idleRepair ? REPAIR_BADGE_CLASS : TRIP_STATUS_CLASS[status],
            )}
          >
            {truck.trip ? tStatus(status) : idleRepair ? tTruck("REPAIR") : t("columns.FREE")}
          </span>
        )}
      </span>

      {truck.driver ? (
        <span className="flex items-center gap-1.5 text-[13px] min-w-0">
          <span className="truncate">{fullName(truck.driver)}</span>
          <OnlineDot user={truck.driver} />
        </span>
      ) : (
        <span className="text-[13px] text-muted-foreground">{t("noDriver")}</span>
      )}

      {truck.trip ? (
        <>
          <span className="text-[13px] font-medium break-words">{truck.trip.title}</span>
          {truck.trip.nextStop && <StopLine stop={truck.trip.nextStop} now={now} />}
        </>
      ) : truck.lastDelivery ? (
        <span className="text-xs text-muted-foreground line-clamp-2">
          {t("freeSince", { when: when(truck.lastDelivery.at.slice(0, 10), format(parseISO(truck.lastDelivery.at), "HH:mm", { locale })) })}
          {truck.lastDelivery.address ? ` · ${truck.lastDelivery.address}` : ""}
        </span>
      ) : null}

      {msg && (
        <span
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs min-w-0",
            unread > 0 ? "bg-primary/10" : "bg-muted",
          )}
        >
          <MsgIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate flex-1 min-w-0">
            <span className="font-semibold">{msg.mine ? t("you") : msg.senderName.split(" ")[0]}:</span>{" "}
            {msg.kind === "voice" ? t("voice") : msg.content}
          </span>
          <span className="shrink-0 text-[11px] text-muted-foreground">{msgTime}</span>
          {unread > 0 && (
            <span className="shrink-0 inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-primary text-primary-foreground text-[11px] font-bold px-1.5 leading-none">
              {unread}
            </span>
          )}
        </span>
      )}

      {(managerName || truck.trip?.late || truck.queued > 0 || idle || (truck.repair && truck.trip)) && (
        <span className="flex flex-wrap gap-1">
          {managerName && (
            <span
              title={t("team.manager", { name: managerName })}
              className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium"
            >
              <UserRound className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{managerName}</span>
            </span>
          )}
          {truck.repair && truck.trip && (
            <span className="rounded-md bg-red-500/12 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-400">
              {tTruck("REPAIR")}
            </span>
          )}
          <IdleBadge truck={truck} now={now} />
          {truck.trip?.late && (
            <span className="rounded-md bg-red-500/12 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-400">
              {t("late")}
            </span>
          )}
          {truck.queued > 0 && (
            <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
              {t("queued", { count: truck.queued })}
            </span>
          )}
        </span>
      )}
    </div>
    {(onNewTask || onDayPlan) && (
      <div className="@container border-t" data-no-drag>
      <div className="flex flex-col divide-y @[16rem]:flex-row @[16rem]:divide-x @[16rem]:divide-y-0">
        {onNewTask && (
          <button
            type="button"
            onClick={onNewTask}
            className="flex flex-1 items-center justify-center gap-1 whitespace-nowrap px-2 py-1.5 text-xs font-medium text-primary hover:bg-primary/5"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t("newTask")}
          </button>
        )}
        {onDayPlan && (
          <button
            type="button"
            onClick={onDayPlan}
            className={cn(
              "flex flex-1 items-center justify-center gap-1 whitespace-nowrap px-2 py-1.5 text-xs font-medium hover:bg-primary/5",
              truck.planSent ? "text-emerald-600 dark:text-emerald-400" : "text-primary",
            )}
            title={truck.planSent ? t("dayPlan.sentToday") : undefined}
          >
            {truck.planSent ? (
              <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {t("dayPlan.button")}
          </button>
        )}
      </div>
      </div>
    )}
    </div>
  );
}
