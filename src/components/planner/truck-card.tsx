"use client";

import { useLocale, useTranslations } from "next-intl";
import { format, parseISO } from "date-fns";
import { FileText, MessageSquare, Mic } from "lucide-react";
import { cn } from "@/lib/utils";
import { fullName } from "@/lib/format";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { TRIP_STATUS_CLASS } from "@/lib/status-tone";
import { LicensePlate } from "@/components/license-plate";
import { OnlineDot } from "@/components/online-dot";
import { relativeDay, windowText, type BoardStop, type BoardTruck } from "@/lib/planner";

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
  const place = stop.type === "WAYPOINT" && stop.name ? stop.name : stop.address;
  return (
    <span className="text-xs text-muted-foreground line-clamp-2">
      {tStop(stop.type)} · {when(stop.windowDate, windowText(stop))}
      {place ? ` · ${place}` : ""}
    </span>
  );
}

export function TruckCard({
  truck,
  now,
  unread,
  selected,
  onOpen,
}: {
  truck: BoardTruck;
  now: string;
  unread: number;
  selected: boolean;
  onOpen: () => void;
}) {
  const t = useTranslations("planner");
  const tStatus = useTranslations("common.tripStatus");
  const locale = dateFnsLocale(useLocale());
  const when = useWhen(now);
  const status = truck.trip?.status ?? "NONE";
  const msg = truck.lastMessage;
  const msgTime = msg
    ? relativeDay(msg.createdAt.slice(0, 10), now) === "today"
      ? format(parseISO(msg.createdAt), "HH:mm", { locale })
      : format(parseISO(msg.createdAt), "dd.MM", { locale })
    : "";
  const MsgIcon = msg?.kind === "voice" ? Mic : msg?.kind === "file" ? FileText : MessageSquare;

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "w-full text-left rounded-xl border bg-card p-3 flex flex-col gap-1.5 transition-colors hover:border-primary/50",
        selected && "border-primary ring-2 ring-primary/15",
        truck.trip?.late && !selected && "border-red-500/50",
      )}
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
        <LicensePlate plate={truck.plate} className="min-w-0" />
        <span
          className={cn(
            "ml-auto shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold",
            TRIP_STATUS_CLASS[status],
          )}
        >
          {tStatus(status)}
        </span>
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

      {(truck.trip?.late || truck.queued > 0) && (
        <span className="flex flex-wrap gap-1">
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
    </button>
  );
}
