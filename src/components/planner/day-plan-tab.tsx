"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { BookmarkPlus, Check, ChevronDown, Loader2, MapPin, Send, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TripStop } from "@/hooks/use-trips";
import {
  useDayPlan,
  useDeleteDayPlanDraft,
  useMarkDayPlanSent,
  useSaveDayPlan,
  useSavedParkings,
  useSaveParking,
} from "@/hooks/use-planner";
import { useConfirm } from "@/components/confirm-dialog";
import { TruckMemo } from "@/components/planner/truck-memo";
import { useAuthStore } from "@/store/auth";
import { enqueueMessage } from "@/lib/message-outbox";
import { externalLinkClick } from "@/lib/open-external";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { stopLabel } from "@/lib/stop-types";
import type { BoardTruck } from "@/lib/planner";
import {
  PAUSE_HOURS,
  arrivalStops,
  composeDayPlanMessage,
  crossingsOnDate,
  draftFromPlan,
  hoursOnDate,
  isEmptyDraft,
  type DayPlan,
  type DayPlanDraft,
} from "@/lib/day-plan";

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const mapsUrl = (q: string) => `https://www.google.com/maps?q=${encodeURIComponent(q)}`;

/** Small caps section title, as in the planner mockup. */
function Caption({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label
      htmlFor={htmlFor}
      className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
    >
      {children}
    </label>
  );
}

/**
 * "План на день" tab of the planner panel: pick the day (today and the next
 * two), fill the plan, see the driver's message, save or send it.
 */
export function DayPlanTab({
  truck,
  today,
  initialDate,
  stops,
}: {
  truck: BoardTruck;
  /** "YYYY-MM-DD", the board's wall clock. */
  today: string;
  /** Open on this day (a calendar cell) instead of today. */
  initialDate?: string;
  /** Stops of the truck's current trip, in order. */
  stops: TripStop[];
}) {
  const t = useTranslations("planner.dayPlan");
  const locale = dateFnsLocale(useLocale());
  // After 18:00 the dispatcher usually plans tomorrow — but today stays first.
  const [date, setDate] = useState(initialDate ?? today);
  // Today and the next two days, plus the calendar's day when it's another.
  const pills = [0, 1, 2].map((n) => addDays(today, n));
  if (initialDate && !pills.includes(initialDate)) {
    pills.push(initialDate);
    pills.sort();
  }
  const { data: plan, isLoading } = useDayPlan(truck.id, date);

  const pill = (d: string) => {
    const day = format(parseISO(d), pills.length > 3 ? "EEEEEE d.MM" : "EEEEEE d", { locale });
    if (d === today) return `${t("today")}, ${day}`;
    if (d === addDays(today, 1)) return `${t("tomorrow")}, ${day}`;
    return day.charAt(0).toUpperCase() + day.slice(1);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1.5" role="group" aria-label={t("date")}>
        {pills.map((d) => {
          const on = date === d;
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              onClick={() => setDate(d)}
              className={cn(
                "flex-1 rounded-lg border px-2 py-1.5 text-sm whitespace-nowrap transition-colors",
                on ? "border-primary bg-primary font-semibold text-primary-foreground" : "hover:bg-accent",
              )}
            >
              {pill(d)}
            </button>
          );
        })}
      </div>

      <TruckMemo key={`${truck.id}:${date}`} truckId={truck.id} date={date} />

      {isLoading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <DayPlanForm
          // A fresh form per day and per saved version of the plan.
          key={`${date}:${plan?.id ?? "new"}`}
          truck={truck}
          date={date}
          plan={plan ?? null}
          stops={stops}
        />
      )}
    </div>
  );
}

function DayPlanForm({
  truck,
  date,
  plan,
  stops,
}: {
  truck: BoardTruck;
  date: string;
  plan: DayPlan | null;
  stops: TripStop[];
}) {
  const t = useTranslations("planner.dayPlan");
  const tMsg = useTranslations("planner.dayPlan.msg");
  const tStop = useTranslations("common.stopType");
  const locale = dateFnsLocale(useLocale());
  const me = useAuthStore((s) => s.user);
  const [draft, setDraft] = useState<DayPlanDraft>(() => draftFromPlan(plan));
  const set = (patch: Partial<DayPlanDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const { data: parkings = [] } = useSavedParkings();
  const saveParking = useSaveParking();
  const savePlan = useSaveDayPlan();
  const markSent = useMarkDayPlanSent();
  const deleteDraft = useDeleteDayPlanDraft();
  const confirm = useConfirm();
  const tActions = useTranslations("common.actions");
  const hasDraft = !!plan && !plan.sentAt && !isEmptyDraft(draftFromPlan(plan));
  const [busy, setBusy] = useState(false);

  const typeLabel = (type: TripStop["type"]) => tStop(type);
  const dayLabel = format(parseISO(date), "EEEEEE, dd.MM", { locale });
  const message = composeDayPlanMessage(draft, {
    date,
    dayLabel,
    stops,
    typeLabel,
    t: (key, values) => tMsg(key, values),
  });
  const empty = isEmptyDraft(draft);
  // The trip chat only when I run that trip; otherwise a direct message.
  const viaTrip = !!truck.trip && !!me && truck.trip.managerId === me.id;

  const destinations = arrivalStops(stops);
  const stop = stops.find((s) => s.id === draft.arrivalStopId);
  const stopHours = stop ? hoursOnDate(stop, date) : null;
  const crossings = crossingsOnDate(stops, date);
  const refFromOrder = !!stop?.ref && draft.ref.trim() === stop.ref;

  const savedParking = parkings.find((p) => p.name === draft.parkingName.trim());
  const parkingChanged =
    !!draft.parkingName.trim() &&
    (!savedParking ||
      (savedParking.coords ?? "") !== draft.parkingCoords.trim() ||
      (savedParking.address ?? "") !== draft.parkingAddress.trim() ||
      savedParking.guarded !== draft.parkingGuarded);

  // Alarm: a time on the plan's day ("YYYY-MM-DDTHH:mm" in the draft).
  const alarmTime = draft.alarmAt ? draft.alarmAt.slice(11, 16) : "";
  const setAlarm = (on: boolean, time = alarmTime || "06:00") =>
    set({ alarmAt: on ? `${date}T${time}` : "" });

  const pickStop = (id: string) => {
    const next = stops.find((s) => s.id === id);
    const prevRef = stop?.ref ?? "";
    set({
      arrivalStopId: id || null,
      // The order's reference comes with the stop, unless one was typed by hand.
      ...(next?.ref && (!draft.ref.trim() || draft.ref.trim() === prevRef) ? { ref: next.ref } : {}),
    });
  };

  const payload = () => ({
    truckId: truck.id,
    date,
    parkingName: draft.parkingName.trim() || null,
    parkingAddress: draft.parkingAddress.trim() || null,
    parkingCoords: draft.parkingCoords.trim() || null,
    parkingGuarded: draft.parkingGuarded,
    pauseHours: draft.pauseHours,
    arrivalTime: draft.arrivalTime || null,
    arrivalStopId: draft.arrivalStopId,
    ref: draft.ref.trim() || null,
    info: draft.info.trim() || null,
    alarmAt: draft.alarmAt ? new Date(draft.alarmAt).toISOString() : null,
  });

  async function save() {
    setBusy(true);
    try {
      await savePlan.mutateAsync(payload());
      toast.success(t("saved"));
    } catch {
      toast.error(t("failed"));
    } finally {
      setBusy(false);
    }
  }

  async function removeDraft() {
    const ok = await confirm({
      title: t("deleteTitle"),
      description: `${truck.plate} · ${dayLabel}`,
      confirmText: tActions("delete"),
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteDraft.mutateAsync({ truckId: truck.id, date });
      // The row itself may stay (a hand-made "Запланована" mark): clear the form.
      setDraft(draftFromPlan(null));
      toast.success(t("deleted"));
    } catch {
      toast.error(t("deleteFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const driverId = truck.driver?.id;
    if (!driverId || empty) return;
    setBusy(true);
    try {
      const saved = await savePlan.mutateAsync(payload());
      enqueueMessage(
        viaTrip && truck.trip
          ? { kind: "trip", scopeId: truck.trip.id, content: message }
          : { kind: "dm", scopeId: driverId, content: message },
      );
      // The server replaces the plan's wake-up for the current driver.
      await markSent.mutateAsync({
        id: saved.id,
        alarmTime: draft.alarmAt || null,
        alarmTitle: t("alarmTitle"),
        alarmNote: draft.parkingName.trim() || undefined,
      });
      toast.success(t("sentToast"));
    } catch {
      toast.error(t("failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Parking */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Caption htmlFor="dp-parking">{t("parking")}</Caption>
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center gap-0.5 text-xs font-medium text-primary hover:underline">
              {t("fromSaved")}
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-72 w-72 overflow-y-auto">
              {parkings.length === 0 && (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">{t("noSaved")}</div>
              )}
              {parkings.map((p) => (
                <DropdownMenuItem
                  key={p.id}
                  onSelect={() =>
                    set({
                      parkingName: p.name,
                      parkingAddress: p.address ?? "",
                      parkingCoords: p.coords ?? "",
                      parkingGuarded: p.guarded,
                    })
                  }
                  className="flex flex-col items-start gap-0"
                >
                  <span className="text-sm">{p.name}</span>
                  {(p.coords || p.guarded) && (
                    <span className="text-xs text-muted-foreground">
                      {[p.coords, p.guarded ? t("guarded") : null].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!parkingChanged || saveParking.isPending}
                onSelect={() =>
                  saveParking.mutate(
                    {
                      name: draft.parkingName.trim(),
                      address: draft.parkingAddress.trim() || null,
                      coords: draft.parkingCoords.trim() || null,
                      guarded: draft.parkingGuarded,
                    },
                    {
                      onSuccess: () => toast.success(t("parkingSaved")),
                      onError: () => toast.error(t("failed")),
                    },
                  )
                }
              >
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                {t("saveParking")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Input
          id="dp-parking"
          value={draft.parkingName}
          onChange={(e) => set({ parkingName: e.target.value })}
          placeholder={t("parkingPlaceholder")}
        />
        <div className="flex gap-1.5">
          <Input
            value={draft.parkingCoords}
            onChange={(e) => set({ parkingCoords: e.target.value })}
            placeholder={t("coordsPlaceholder")}
            aria-label={t("coords")}
            className="tabular-nums"
          />
          {draft.parkingCoords.trim() || draft.parkingName.trim() ? (
            <Button asChild variant="outline">
              <a
                href={mapsUrl(draft.parkingCoords.trim() || draft.parkingName.trim())}
                target="_blank"
                rel="noreferrer"
                onClick={(e) =>
                  externalLinkClick(e, mapsUrl(draft.parkingCoords.trim() || draft.parkingName.trim()))
                }
              >
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {t("map")}
              </a>
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled>
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {t("map")}
            </Button>
          )}
        </div>
        <label className="flex w-fit items-center gap-2 text-sm">
          <Checkbox
            checked={draft.parkingGuarded}
            onCheckedChange={(v) => set({ parkingGuarded: v === true })}
          />
          {t("guarded")}
        </label>
      </section>

      {/* Pause + planned arrival */}
      <section className="grid grid-cols-[auto_1fr] gap-3">
        <div className="flex flex-col gap-2">
          <Caption>{t("pause")}</Caption>
          <div className="flex rounded-lg border p-0.5" role="group" aria-label={t("pause")}>
            {PAUSE_HOURS.map((h) => {
              const on = draft.pauseHours === h;
              return (
                <button
                  key={h}
                  type="button"
                  aria-pressed={on}
                  aria-label={t("hours", { hours: h })}
                  onClick={() => set({ pauseHours: on ? null : h })}
                  className={cn(
                    "min-w-9 rounded-md px-2 py-1 text-sm transition-colors",
                    on ? "bg-primary/10 font-semibold text-primary shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {h}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Caption htmlFor="dp-arrival">{t("arrival")}</Caption>
          <Input
            id="dp-arrival"
            type="time"
            value={draft.arrivalTime}
            onChange={(e) => set({ arrivalTime: e.target.value })}
            className="tabular-nums"
          />
        </div>
      </section>

      {/* Where + ref */}
      <section className="grid grid-cols-2 gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <Caption>{t("arrivalStop")}</Caption>
          <select
            value={draft.arrivalStopId ?? ""}
            onChange={(e) => pickStop(e.target.value)}
            aria-label={t("arrivalStop")}
            className="h-9 w-full min-w-0 truncate rounded-md border border-input bg-transparent px-3 text-sm shadow-xs dark:bg-input/30"
          >
            <option value="">{destinations.length ? t("noStop") : t("noTripStops")}</option>
            {destinations.map((s) => (
              <option key={s.id} value={s.id}>
                {stopLabel(s, typeLabel)}
                {s.address ? ` · ${s.address}` : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <span className="flex items-center gap-1.5">
            <Caption htmlFor="dp-ref">{t("ref")}</Caption>
            {refFromOrder && (
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                {t("fromOrder")}
              </span>
            )}
          </span>
          <Input id="dp-ref" value={draft.ref} onChange={(e) => set({ ref: e.target.value })} className="tabular-nums" />
        </div>
      </section>

      {/* What the order says about that day */}
      {(stopHours || crossings.length > 0) && (
        <section className="flex flex-col gap-1.5 rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-primary">{t("fromOrder")}</span>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            {stopHours && (
              <>
                <dt className="text-muted-foreground">{t("workingHours")}</dt>
                <dd>
                  {format(parseISO(date), "EEEEEE", { locale })} {stopHours}
                </dd>
              </>
            )}
            {crossings.map((c) => (
              <div key={c.id} className="contents">
                <dt className="text-muted-foreground">{stopLabel(c, typeLabel)}</dt>
                <dd>
                  {[c.address, c.windowStart, c.ref ? tMsg("booking", { ref: c.ref }) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </dd>
              </div>
            ))}
          </dl>
          <span className="text-xs text-muted-foreground">{t("crossingHint")}</span>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <Caption htmlFor="dp-info">{t("info")}</Caption>
        <Textarea
          id="dp-info"
          value={draft.info}
          onChange={(e) => set({ info: e.target.value })}
          placeholder={t("infoPlaceholder")}
          rows={2}
        />
      </section>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">
          <Checkbox
            checked={!!draft.alarmAt}
            onCheckedChange={(v) => setAlarm(v === true)}
            disabled={!truck.driver}
          />
          {t("alarmAt")}
        </label>
        <Input
          type="time"
          value={alarmTime}
          onChange={(e) => e.target.value && setAlarm(true, e.target.value)}
          disabled={!truck.driver}
          aria-label={t("alarm")}
          className="h-8 w-28 tabular-nums"
        />
        <span className="text-xs text-muted-foreground">{t("alarmHint")}</span>
      </div>

      {/* What the driver gets */}
      <section className="flex flex-col gap-2">
        <Caption>{t("preview")}</Caption>
        <div className="rounded-xl bg-primary/5 p-3 text-sm">
          {empty ? (
            <span className="text-muted-foreground">{t("previewEmpty")}</span>
          ) : (
            <p className="whitespace-pre-wrap break-words">
              <span className="font-semibold">{message.split("\n")[0]}</span>
              {"\n"}
              {message.split("\n").slice(1).join("\n")}
            </p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            {!truck.driver ? t("noDriver") : viaTrip ? t("viaTrip") : t("viaDm")}
            {draft.alarmAt ? ` · ${t("alarmNote", { time: alarmTime })}` : ""}
          </p>
        </div>
      </section>

      <div className="sticky bottom-0 -mx-1 flex items-center gap-2 border-t bg-background px-1 pt-3 pb-1">
        {plan?.sentAt && (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {t("sentAt", { time: format(parseISO(plan.sentAt), "dd.MM HH:mm") })}
          </span>
        )}
        {hasDraft && (
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            disabled={busy}
            onClick={removeDraft}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {t("deleteDraft")}
          </Button>
        )}
        <Button type="button" variant="outline" className="ml-auto" disabled={busy} onClick={save}>
          {t("save")}
        </Button>
        <Button type="button" disabled={busy || empty || !truck.driver} onClick={send}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {plan?.sentAt ? t("resend") : t("send")}
        </Button>
      </div>
    </div>
  );
}
