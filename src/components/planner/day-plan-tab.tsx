"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { BookmarkPlus, Check, ChevronDown, Loader2, MapPin, MapPinned, Plus, Send, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
import { ParkingMapDialog } from "@/components/planner/parking-map-dialog";
import { TruckMemo } from "@/components/planner/truck-memo";
import { useAuthStore } from "@/store/auth";
import { enqueueMessage } from "@/lib/message-outbox";
import { externalLinkClick } from "@/lib/open-external";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { stopLabel } from "@/lib/stop-types";
import type { BoardTruck } from "@/lib/planner";
import {
  MAX_PARKINGS,
  PAUSE_HOURS,
  arrivalStops,
  composeDayPlanMessage,
  crossingsOnDate,
  draftFromPlan,
  emptyParking,
  filledParkings,
  hoursOnDate,
  isEmptyDraft,
  type DayPlan,
  type DayPlanDraft,
  type ParkingDraft,
} from "@/lib/day-plan";
import { addParking, inPlan, parseCoords, removeParkingAt, searchSaved } from "@/lib/road-places";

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
  withParkings,
}: {
  truck: BoardTruck;
  /** Picked on the planner's map: goes into the form right away. */
  withParkings?: ParkingDraft[];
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
  /** The picked parkings went into a saved plan: a fresh form must not add them again. */
  const [picksUsed, setPicksUsed] = useState(false);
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
          withParkings={picksUsed ? undefined : withParkings}
          onKeep={() => setPicksUsed(true)}
        />
      )}
    </div>
  );
}

/** Saved parkings drawn in the menu at once; the search finds the rest. */
const SAVED_SHOWN = 50;

/** One parking option: name and coordinates; picked from the saved ones or typed. */
function ParkingFields({
  value,
  number,
  onChange,
  onRemove,
}: {
  value: ParkingDraft;
  /** Its place in the list; null when it is the only one. */
  number: number | null;
  onChange: (patch: Partial<ParkingDraft>) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("planner.dayPlan");
  const id = useId();
  const { data: parkings = [] } = useSavedParkings();
  const saveParking = useSaveParking();
  const tMap = useTranslations("planner.parkingMap");
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const matches = searchSaved(parkings, query);

  const name = value.name.trim();
  const address = value.address.trim();
  const coords = value.coords.trim();
  // Two companies may have places of the same name.
  const changed =
    !!name &&
    !parkings.some((p) => p.name === name && (p.coords ?? "") === coords && (p.address ?? "") === address);
  const map = coords || name ? mapsUrl(coords || name) : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Caption htmlFor={id}>{number ? `${t("parking")} ${number}` : t("parking")}</Caption>
        <div className="flex items-center gap-2">
          <Popover
            open={menuOpen}
            onOpenChange={(o) => {
              setMenuOpen(o);
              setQuery("");
            }}
          >
            <PopoverTrigger className="inline-flex items-center gap-0.5 text-xs font-medium text-primary hover:underline">
              {t("fromSaved")}
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent align="end" className="flex w-72 flex-col gap-1 p-1">
              {parkings.length === 0 ? (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">{t("noSaved")}</div>
              ) : (
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={tMap("searchSaved")}
                  aria-label={tMap("searchSaved")}
                  className="h-8"
                />
              )}
              <div className="max-h-60 overflow-y-auto">
                {matches.slice(0, SAVED_SHOWN).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onChange({
                        name: p.name,
                        address: p.address ?? "",
                        coords: p.coords ?? "",
                        guarded: p.guarded,
                      });
                      setMenuOpen(false);
                    }}
                    className="flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                  >
                    <span className="text-sm break-words">{p.name}</span>
                    {p.coords && <span className="text-xs text-muted-foreground">{p.coords}</span>}
                  </button>
                ))}
                {parkings.length > 0 && matches.length === 0 && (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">{tMap("savedNotFound")}</div>
                )}
                {matches.length > SAVED_SHOWN && (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    {tMap("savedMore", { shown: SAVED_SHOWN, total: matches.length })}
                  </div>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start"
                disabled={!changed || saveParking.isPending}
                onClick={() => {
                  setMenuOpen(false);
                  saveParking.mutate(
                    { name, address: address || null, coords: coords || null, guarded: value.guarded },
                    {
                      // Somebody's place on the same spot comes back under its own name.
                      onSuccess: (p) => {
                        onChange({ name: p.name, coords: p.coords ?? "", address: p.address ?? "" });
                        toast.success(t("parkingSaved"));
                      },
                      onError: () => toast.error(t("failed")),
                    },
                  );
                }}
              >
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                {t("saveParking")}
              </Button>
            </PopoverContent>
          </Popover>
          {number && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`${t("removeParking")} ${number}`}
              title={t("removeParking")}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <Input
        id={id}
        value={value.name}
        maxLength={120}
        onChange={(e) => onChange({ name: e.target.value })}
        placeholder={t("parkingPlaceholder")}
      />
      <div className="flex gap-1.5">
        <Input
          value={value.coords}
          maxLength={80}
          onChange={(e) => onChange({ coords: e.target.value })}
          placeholder={t("coordsPlaceholder")}
          aria-label={t("coords")}
          className="tabular-nums"
        />
        {map ? (
          <Button asChild variant="outline">
            <a href={map} target="_blank" rel="noreferrer" onClick={(e) => externalLinkClick(e, map)}>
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
    </div>
  );
}

function DayPlanForm({
  truck,
  date,
  plan,
  stops,
  withParkings,
  onKeep,
}: {
  truck: BoardTruck;
  date: string;
  plan: DayPlan | null;
  withParkings?: ParkingDraft[];
  /** Before the form is saved or deleted. */
  onKeep: () => void;
  stops: TripStop[];
}) {
  const t = useTranslations("planner.dayPlan");
  const tMsg = useTranslations("planner.dayPlan.msg");
  const tMap = useTranslations("planner.parkingMap");
  const [mapOpen, setMapOpen] = useState(false);
  const tStop = useTranslations("common.stopType");
  const locale = dateFnsLocale(useLocale());
  const me = useAuthStore((s) => s.user);
  const [draft, setDraft] = useState<DayPlanDraft>(() => {
    const d = draftFromPlan(plan);
    return { ...d, parkings: (withParkings ?? []).reduce(addParking, d.parkings) };
  });
  /** Picked on the map, but the plan already had others. */
  const [leftOut] = useState(
    () =>
      (withParkings ?? []).filter((p) => {
        const at = parseCoords(p.coords);
        return at && !inPlan({ lat: at[0], lng: at[1] }, draft.parkings);
      }).length,
  );
  const set = (patch: Partial<DayPlanDraft>) => setDraft((d) => ({ ...d, ...patch }));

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

  const payload = () => {
    const [first, ...more] = filledParkings(draft).map((p) => ({
      name: p.name || null,
      address: p.address || null,
      coords: p.coords || null,
      guarded: p.guarded,
    }));
    return {
      truckId: truck.id,
      date,
      parkingName: first?.name ?? null,
      parkingAddress: first?.address ?? null,
      parkingCoords: first?.coords ?? null,
      parkingGuarded: first?.guarded ?? false,
      moreParkings: more,
      pauseHours: draft.pauseHours,
      arrivalTime: draft.arrivalTime || null,
      arrivalStopId: draft.arrivalStopId,
      ref: draft.ref.trim() || null,
      info: draft.info.trim() || null,
      alarmAt: draft.alarmAt ? new Date(draft.alarmAt).toISOString() : null,
    };
  };

  async function save() {
    setBusy(true);
    try {
      onKeep();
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
      onKeep();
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
      onKeep();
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
        alarmNote: filledParkings(draft).map((p) => p.name).filter(Boolean).join(" / ").slice(0, 500) || undefined,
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
      {/* Parkings to choose from */}
      <section className="flex flex-col gap-3">
        {draft.parkings.map((p, i) => (
          <ParkingFields
            key={i}
            value={p}
            number={draft.parkings.length > 1 ? i + 1 : null}
            onChange={(patch) =>
              setDraft((d) => ({ ...d, parkings: d.parkings.map((k, n) => (n === i ? { ...k, ...patch } : k)) }))
            }
            onRemove={() => setDraft((d) => ({ ...d, parkings: d.parkings.filter((_, n) => n !== i) }))}
          />
        ))}
        {leftOut > 0 && (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
            {tMap("leftOut", { count: leftOut, max: MAX_PARKINGS })}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={() => setMapOpen(true)}>
            <MapPinned className="h-4 w-4" aria-hidden="true" />
            {tMap("pick")}
          </Button>
          {draft.parkings.length < MAX_PARKINGS && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-fit text-primary hover:text-primary"
              onClick={() => setDraft((d) => ({ ...d, parkings: [...d.parkings, emptyParking()] }))}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("addParking")}
            </Button>
          )}
        </div>
        {mapOpen && (
          <ParkingMapDialog
            onOpenChange={setMapOpen}
            subtitle={[truck.plate, truck.trip?.title].filter(Boolean).join(" · ")}
            truckId={truck.id}
            loaded={truck.trip?.loaded ?? false}
            stops={stops}
            parkings={draft.parkings}
            onAdd={(p) => setDraft((d) => ({ ...d, parkings: addParking(d.parkings, p) }))}
            onRemove={(p) => setDraft((d) => ({ ...d, parkings: removeParkingAt(d.parkings, p) }))}
          />
        )}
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
