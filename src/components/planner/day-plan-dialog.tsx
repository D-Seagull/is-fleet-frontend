"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { Bookmark, Check, Loader2, Send, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LicensePlate } from "@/components/license-plate";
import { useTripsByTruck, type TripStop } from "@/hooks/use-trips";
import {
  useDayPlan,
  useMarkDayPlanSent,
  useSaveDayPlan,
  useSavedParkings,
  useSaveParking,
} from "@/hooks/use-planner";
import { useAuthStore } from "@/store/auth";
import { enqueueMessage } from "@/lib/message-outbox";
import { fullName } from "@/lib/format";
import { stopLabel } from "@/lib/stop-types";
import type { BoardTruck } from "@/lib/planner";
import {
  PAUSE_HOURS,
  arrivalStops,
  composeDayPlanMessage,
  draftFromPlan,
  isEmptyDraft,
  type DayPlan,
  type DayPlanDraft,
} from "@/lib/day-plan";

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * "План на день" for one truck: parking, pause, planned arrival, ref, info and
 * a wake-up alarm — saved per truck and day, sent to the driver as a chat
 * message (the trip chat when I run that trip, otherwise a direct message).
 */
export function DayPlanDialog({
  truck,
  today,
  open,
  onOpenChange,
}: {
  truck: BoardTruck;
  /** "YYYY-MM-DD", the board's wall clock. */
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("planner.dayPlan");
  const [date, setDate] = useState(today);
  const { data: plan, isLoading } = useDayPlan(truck.id, date);
  const { data: trips } = useTripsByTruck(truck.id);
  const stops = useMemo(() => {
    const trip = trips?.find((x) => x.id === truck.trip?.id);
    return [...(trip?.stops ?? [])].sort((a, b) => a.order - b.order);
  }, [trips, truck.trip?.id]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {t("title")}
            <LicensePlate plate={truck.plate} />
          </DialogTitle>
          <DialogDescription>
            {truck.driver ? fullName(truck.driver) : t("noDriver")}
            {truck.trip ? ` · ${truck.trip.title}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-1.5">
          {[0, 1].map((n) => {
            const d = addDays(today, n);
            return (
              <Button
                key={n}
                type="button"
                size="sm"
                variant={date === d ? "default" : "outline"}
                onClick={() => setDate(d)}
              >
                {n === 0 ? t("today") : t("tomorrow")}
              </Button>
            );
          })}
          <Input
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="w-auto"
            aria-label={t("date")}
          />
        </div>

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
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DayPlanForm({
  truck,
  date,
  plan,
  stops,
  onDone,
}: {
  truck: BoardTruck;
  date: string;
  plan: DayPlan | null;
  stops: TripStop[];
  onDone: () => void;
}) {
  const t = useTranslations("planner.dayPlan");
  const tMsg = useTranslations("planner.dayPlan.msg");
  const tStop = useTranslations("common.stopType");
  const me = useAuthStore((s) => s.user);
  const [draft, setDraft] = useState<DayPlanDraft>(() => draftFromPlan(plan));
  const set = (patch: Partial<DayPlanDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const { data: parkings = [] } = useSavedParkings();
  const saveParking = useSaveParking();
  const savePlan = useSaveDayPlan();
  const markSent = useMarkDayPlanSent();
  const [busy, setBusy] = useState(false);

  const destinations = arrivalStops(stops);
  const typeLabel = (type: TripStop["type"]) => tStop(type);
  const message = composeDayPlanMessage(draft, {
    date,
    stops,
    typeLabel,
    t: (key, values) => tMsg(key, values),
  });
  const empty = isEmptyDraft(draft);
  // The trip chat only when I run that trip; otherwise a direct message.
  const viaTrip = !!truck.trip && !!me && truck.trip.managerId === me.id;
  const savedParking = parkings.find((p) => p.name === draft.parkingName.trim());
  const parkingChanged =
    !!draft.parkingName.trim() &&
    (!savedParking ||
      (savedParking.coords ?? "") !== draft.parkingCoords.trim() ||
      (savedParking.address ?? "") !== draft.parkingAddress.trim() ||
      savedParking.guarded !== draft.parkingGuarded);

  const pickParkingName = (name: string) => {
    const hit = parkings.find((p) => p.name === name);
    set(
      hit
        ? {
            parkingName: hit.name,
            parkingAddress: hit.address ?? "",
            parkingCoords: hit.coords ?? "",
            parkingGuarded: hit.guarded,
          }
        : { parkingName: name },
    );
  };

  const pickStop = (id: string) => {
    const stop = stops.find((s) => s.id === id);
    set({
      arrivalStopId: id || null,
      // The order's reference comes with the stop unless one is typed already.
      ...(stop?.ref && !draft.ref.trim() ? { ref: stop.ref } : {}),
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
    // Wall clock of the driver, like the Alarm tab (no zone → driver's zone).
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
      onDone();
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
        <Label htmlFor="dp-parking">{t("parking")}</Label>
        <div className="flex gap-1.5">
          <Input
            id="dp-parking"
            list="dp-parkings"
            value={draft.parkingName}
            onChange={(e) => pickParkingName(e.target.value)}
            placeholder={t("parkingPlaceholder")}
          />
          <datalist id="dp-parkings">
            {parkings.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>
          <Button
            type="button"
            variant="outline"
            size="icon"
            title={t("saveParking")}
            aria-label={t("saveParking")}
            disabled={!parkingChanged || saveParking.isPending}
            onClick={() =>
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
            {savedParking && !parkingChanged ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
          </Button>
        </div>
        <div className="grid gap-1.5 sm:grid-cols-2">
          <Input
            value={draft.parkingAddress}
            onChange={(e) => set({ parkingAddress: e.target.value })}
            placeholder={t("addressPlaceholder")}
            aria-label={t("address")}
          />
          <Input
            value={draft.parkingCoords}
            onChange={(e) => set({ parkingCoords: e.target.value })}
            placeholder={t("coordsPlaceholder")}
            aria-label={t("coords")}
          />
        </div>
        <label className="flex w-fit items-center gap-2 text-sm">
          <Checkbox
            checked={draft.parkingGuarded}
            onCheckedChange={(v) => set({ parkingGuarded: v === true })}
          />
          <ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          {t("guarded")}
        </label>
      </section>

      {/* Pause */}
      <section className="flex flex-col gap-2">
        <Label>{t("pause")}</Label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("pause")}>
          {PAUSE_HOURS.map((h) => {
            const on = draft.pauseHours === h;
            return (
              <button
                key={h}
                type="button"
                aria-pressed={on}
                onClick={() => set({ pauseHours: on ? null : h })}
                className={cn(
                  "rounded-md border px-3 py-1 text-sm transition-colors",
                  on ? "border-primary bg-primary/10 font-semibold text-primary" : "hover:bg-accent",
                )}
              >
                {t("hours", { hours: h })}
              </button>
            );
          })}
        </div>
      </section>

      {/* Planned arrival */}
      <section className="flex flex-col gap-2">
        <Label htmlFor="dp-arrival">{t("arrival")}</Label>
        <div className="flex gap-1.5">
          <Input
            id="dp-arrival"
            type="time"
            value={draft.arrivalTime}
            onChange={(e) => set({ arrivalTime: e.target.value })}
            className="w-32 shrink-0"
          />
          <select
            value={draft.arrivalStopId ?? ""}
            onChange={(e) => pickStop(e.target.value)}
            aria-label={t("arrivalStop")}
            className="h-9 w-0 min-w-0 flex-1 truncate rounded-md border border-input bg-transparent px-3 text-sm shadow-xs dark:bg-input/30"
          >
            <option value="">{destinations.length ? t("noStop") : t("noTripStops")}</option>
            {destinations.map((s, i) => (
              <option key={s.id} value={s.id}>
                {i + 1}. {stopLabel(s, typeLabel)}
                {s.address ? ` — ${s.address}` : ""}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="grid gap-2 sm:grid-cols-[1fr_2fr]">
        <div className="flex flex-col gap-2">
          <Label htmlFor="dp-ref">{t("ref")}</Label>
          <Input id="dp-ref" value={draft.ref} onChange={(e) => set({ ref: e.target.value })} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="dp-alarm">{t("alarm")}</Label>
          <div className="flex gap-1.5">
            <Input
              id="dp-alarm"
              type="datetime-local"
              value={draft.alarmAt}
              onChange={(e) => set({ alarmAt: e.target.value })}
              disabled={!truck.driver}
            />
            {draft.alarmAt && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("alarmClear")}
                onClick={() => set({ alarmAt: "" })}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
          <span className="text-xs text-muted-foreground">{t("alarmHint")}</span>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <Label htmlFor="dp-info">{t("info")}</Label>
        <Textarea
          id="dp-info"
          value={draft.info}
          onChange={(e) => set({ info: e.target.value })}
          placeholder={t("infoPlaceholder")}
          rows={3}
        />
      </section>

      {/* What the driver gets */}
      <section className="flex flex-col gap-2">
        <Label>{t("preview")}</Label>
        <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/50 p-3 font-sans text-sm">
          {empty ? <span className="text-muted-foreground">{t("previewEmpty")}</span> : message}
        </pre>
        <span className="text-xs text-muted-foreground">
          {!truck.driver ? t("noDriver") : viaTrip ? t("viaTrip") : t("viaDm")}
        </span>
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        {plan?.sentAt && (
          <span className="mr-auto inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {t("sentAt", { time: format(parseISO(plan.sentAt), "dd.MM HH:mm") })}
          </span>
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
