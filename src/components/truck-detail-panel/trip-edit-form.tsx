"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUpdateTripInfo, type StopType, type Trip } from "@/hooks/use-trips";
import { StopRow, InsertStopButton, emptyStop, todayLocal, type StopRowData } from "./stop-row";
import { buildStopsPayload } from "./new-trip-dialog";
import { ConditionsPicker } from "./conditions";
import { extractPostcodeCity } from "./utils";

/** Назва рейсу з адрес: перше завантаження → останнє розвантаження. */
function deriveTripTitle(rows: StopRowData[]): string {
  const from = rows.find((s) => s.type === "LOADING")?.address;
  const to = [...rows].reverse().find((s) => s.type === "UNLOADING")?.address;
  const fromShort = from ? extractPostcodeCity(from) : "";
  const toShort = to ? extractPostcodeCity(to) : "";
  return [fromShort, toShort].filter(Boolean).join(" → ");
}

const toRow = (s: Trip["stops"][number]): StopRowData => ({
  type: s.type,
  name: s.name ?? "",
  address: s.address ?? "",
  ref: s.ref ?? "",
  coords: s.coords ?? "",
  windowDate: s.windowDate ?? todayLocal(),
  windowStart: s.windowStart ?? "00:00",
  windowEnd: s.windowEnd ?? "00:00",
  windowEndDate: s.windowEndDate ?? "",
});

interface Draft {
  stops: StopRowData[];
  title: string;
  /** Назва введена вручну → не перезаписуємо автоматично з адрес. */
  titleEdited: boolean;
  notes: string;
  conditions: string[];
  orderNumber: string;
}

function draftOf(trip: Trip): Draft {
  const stops = trip.stops.length
    ? trip.stops.map(toRow)
    : [emptyStop("LOADING"), emptyStop("UNLOADING")];
  return {
    stops,
    title: trip.title ?? "",
    titleEdited: !!trip.title && trip.title !== deriveTripTitle(stops),
    notes: trip.notes ?? "",
    conditions: trip.conditions ?? [],
    orderNumber: trip.orderNumber ?? "",
  };
}

/**
 * The trip editor: in the trip card's dialog, or — `inline` — filling the
 * planner's task tab, with its buttons at the bottom and always open.
 */
export function TripEditForm({
  trip,
  truckId,
  inline = false,
  onClose,
}: {
  trip: Trip;
  truckId: string;
  inline?: boolean;
  /** Saved or cancelled (the dialog closes). */
  onClose?: () => void;
}) {
  const t = useTranslations("truckPanel.trips");
  const tNewTrip = useTranslations("truckPanel.newTrip");
  const tActions = useTranslations("common.actions");
  const updateInfo = useUpdateTripInfo(truckId);
  const [base, setBase] = useState(() => ({ updatedAt: trip.updatedAt, draft: draftOf(trip) }));
  const [draft, setDraft] = useState(base.draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base.draft);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  // Changed elsewhere meanwhile (dates dragged, another manager): show that,
  // unless something is typed here.
  if (trip.updatedAt !== base.updatedAt && !dirty && !updateInfo.isPending) {
    const next = draftOf(trip);
    setBase({ updatedAt: trip.updatedAt, draft: next });
    setDraft(next);
  }

  const setStops = (fn: (stops: StopRowData[]) => StopRowData[]) =>
    setDraft((d) => {
      const stops = fn(d.stops);
      return { ...d, stops, title: d.titleEdited ? d.title : deriveTripTitle(stops) };
    });
  const insertStop = (idx: number, type: StopType) =>
    setStops((prev) => [...prev.slice(0, idx), emptyStop(type), ...prev.slice(idx)]);
  const moveStop = (idx: number, dir: -1 | 1) =>
    setStops((prev) => {
      const j = idx + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });

  async function save() {
    try {
      await updateInfo.mutateAsync({
        id: trip.id,
        title: draft.title.trim() || undefined,
        notes: draft.notes,
        conditions: draft.conditions,
        orderNumber: draft.orderNumber || undefined,
        stops: buildStopsPayload(draft.stops),
      });
      // What is on screen is the saved version now; the refetched trip follows.
      setBase((b) => ({ ...b, draft }));
      if (inline) toast.success(t("saved"));
      onClose?.();
    } catch {
      toast.error(t("saveFailed"));
    }
  }

  function cancel() {
    setDraft(base.draft);
    onClose?.();
  }

  const buttons = (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={inline ? undefined : "h-7 text-xs"}
        onClick={cancel}
        disabled={updateInfo.isPending || (inline && !dirty)}
      >
        {tActions("cancel")}
      </Button>
      <Button
        type="button"
        size="sm"
        className={inline ? undefined : "h-7 text-xs"}
        onClick={save}
        disabled={updateInfo.isPending || (inline && !dirty)}
      >
        {updateInfo.isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
        {tActions("save")}
      </Button>
    </>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Назва рейсу (автозаповнення з адрес · редагується вручну) */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Label className="text-xs">{tNewTrip("tripNameLabel")}</Label>
          <span className="text-[11px] text-muted-foreground">{tNewTrip("tripNameHint")}</span>
        </div>
        <Input
          placeholder={tNewTrip("tripNamePlaceholder")}
          value={draft.title}
          onChange={(e) => set({ title: e.target.value, titleEdited: true })}
          className="h-8 text-sm"
        />
      </div>
      {/* № замовлення */}
      <div className="flex flex-col gap-1">
        <Label className="text-xs">{tNewTrip("orderNumberLabel")}</Label>
        <Input
          placeholder={t("orderShortPlaceholder")}
          value={draft.orderNumber}
          onChange={(e) => set({ orderNumber: e.target.value })}
          className="h-8 text-sm"
        />
      </div>
      {!inline && <div className="flex items-center justify-end gap-2">{buttons}</div>}

      {/* Маршрут — упорядкований список стопів; «+» вставляє між пунктами */}
      <div className="flex flex-col gap-2">
        <Label className="text-xs">{tNewTrip("routeLabel")}</Label>
        <div className="flex flex-col gap-2">
          {draft.stops.map((stop, i) => (
            <div key={i} className="flex flex-col gap-2">
              <InsertStopButton onInsert={(type) => insertStop(i, type)} />
              <StopRow
                index={i}
                value={stop}
                onChange={(v) => setStops((prev) => prev.map((s, k) => (k === i ? v : s)))}
                onRemove={() => setStops((prev) => prev.filter((_, k) => k !== i))}
                canRemove={draft.stops.length > 1}
                onMoveUp={() => moveStop(i, -1)}
                onMoveDown={() => moveStop(i, 1)}
                canMoveUp={i > 0}
                canMoveDown={i < draft.stops.length - 1}
              />
            </div>
          ))}
          <InsertStopButton onInsert={(type) => insertStop(draft.stops.length, type)} />
        </div>
      </div>

      <div className="border-t pt-2">
        <ConditionsPicker value={draft.conditions} onChange={(conditions) => set({ conditions })} />
      </div>

      <div className="flex flex-col gap-1 border-t pt-2">
        <Label className="text-xs">{tNewTrip("notesLabel")}</Label>
        <Textarea
          placeholder={tNewTrip("notesPlaceholder")}
          value={draft.notes}
          onChange={(e) => set({ notes: e.target.value })}
          rows={2}
          className="resize-none text-xs"
        />
      </div>

      {inline && (
        <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-2 border-t bg-background px-1 pt-3 pb-1">
          {buttons}
        </div>
      )}
    </div>
  );
}
