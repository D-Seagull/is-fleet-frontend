"use client";

import { useState } from "react";
import {
  MapPin,
  X,
  Copy,
  ExternalLink,
  ChevronUp,
  ChevronDown,
  Plus,
  PackagePlus,
  PackageMinus,
  BedDouble,
  Ship,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { StopType } from "@/hooks/use-trips";
import { HourScale, TimeInput24 } from "./time-window";
import { openExternal } from "@/lib/open-external";
import {
  STOP_TYPES,
  NAME_PRESETS,
  hasStopName,
  stopLabel,
  stopTextClass,
} from "@/lib/stop-types";

export interface StopRowData {
  type: StopType;
  name: string; // мітка для WAYPOINT / "Додаткова зупинка"
  address: string;
  ref: string;
  coords: string;
  windowDate: string; // "YYYY-MM-DD"
  windowStart: string; // "HH:mm"
  windowEnd: string; // "HH:mm"
  /** "YYYY-MM-DD" when the window runs overnight (a parking); "" = same day. */
  windowEndDate?: string;
  /** Read from a transport order and flagged for a look ("fill from order"). */
  review?: { note: string | null; page: number | null } | null;
  /** PDF page of the order this stop came from. */
  page?: number | null;
}

export { STOP_TYPES };

/** Колір за типом стопа (текст). */
export const stopTypeColor = (type: StopType): string => stopTextClass(type);

/** Іконка кнопки типу в попапі. */
function typeIcon(type: StopType) {
  if (type === "LOADING") return PackagePlus;
  if (type === "UNLOADING") return PackageMinus;
  if (type === "PARKING") return BedDouble;
  if (type === "CROSSING") return Ship;
  return MapPin;
}

/** The icon of a stop type, as a component (picked outside render). */
function StopTypeIcon({ type, className }: { type: StopType; className?: string }) {
  if (type === "LOADING") return <PackagePlus className={className} />;
  if (type === "UNLOADING") return <PackageMinus className={className} />;
  if (type === "PARKING") return <BedDouble className={className} />;
  if (type === "CROSSING") return <Ship className={className} />;
  return <MapPin className={className} />;
}

/** Today in the user's local timezone as YYYY-MM-DD (не toISOString — той дає UTC). */
export function todayLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// A new stop starts with the usual working window; change it if it differs.
export const DEFAULT_WINDOW = { start: "08:00", end: "16:00" };

export const emptyStop = (type: StopType = "LOADING"): StopRowData => ({
  type,
  name: "",
  address: "",
  ref: "",
  coords: "",
  windowDate: todayLocal(),
  windowStart: DEFAULT_WINDOW.start,
  windowEnd: DEFAULT_WINDOW.end,
});

/** Список 3 типів стопа для попапа (вставка нового / зміна типу наявного). */
function TypeMenuList({ onPick }: { onPick: (type: StopType) => void }) {
  const tStopType = useTranslations("common.stopType");
  return (
    <div className="flex flex-col">
      {STOP_TYPES.map((tp) => {
        const Icon = typeIcon(tp);
        return (
          <button
            key={tp}
            type="button"
            onClick={() => onPick(tp)}
            className={cn(
              "flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-accent transition-colors",
              stopTypeColor(tp),
            )}
          >
            <Icon className="h-4 w-4" />
            {tStopType(tp)}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Тонкий роздільник із «+» посередині. Клік відкриває попап із вибором типу,
 * після чого стоп вставляється саме в цю позицію маршруту.
 */
export function InsertStopButton({
  onInsert,
}: {
  onInsert: (type: StopType) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <div className="h-px flex-1 bg-border" />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-6 w-6 items-center justify-center rounded-full border bg-background text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-52 p-1">
          <TypeMenuList
            onPick={(tp) => {
              onInsert(tp);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

export function StopRow({
  index,
  value,
  onChange,
  onRemove,
  canRemove,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
}: {
  index: number;
  value: StopRowData;
  onChange: (v: StopRowData) => void;
  onRemove: () => void;
  canRemove: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}) {
  const t = useTranslations("truckPanel.stop");
  const tStopType = useTranslations("common.stopType");
  const tPreset = useTranslations("common.waypointPreset");
  const [typeOpen, setTypeOpen] = useState(false);
  const color = stopTypeColor(value.type);
  const label = stopLabel(value, (tp) => tStopType(tp));
  const presets = NAME_PRESETS[value.type] ?? [];

  function set(field: keyof StopRowData, val: string) {
    onChange({ ...value, [field]: val });
  }

  return (
    <div className="rounded-lg border bg-muted/30 p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Popover open={typeOpen} onOpenChange={setTypeOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              title={t("changeType")}
              className={cn(
                "text-xs font-medium flex items-center gap-1 min-w-0 rounded px-1 -mx-1 py-0.5 hover:bg-accent transition-colors",
                color,
              )}
            >
              <StopTypeIcon type={value.type} className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {index + 1}. {label}
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-52 p-1">
            <TypeMenuList
              onPick={(tp) => {
                onChange({ ...value, type: tp });
                setTypeOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            disabled={!canMoveUp}
            onClick={onMoveUp}
            title={t("moveUp")}
          >
            <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            disabled={!canMoveDown}
            onClick={onMoveDown}
            title={t("moveDown")}
          >
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
          {canRemove && (
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              onClick={onRemove}
              title={t("remove")}
            >
              <X className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
          )}
        </div>
      </div>

      {/* Назва (кастомс, назва паркінгу, вид переправи) + пресети */}
      {hasStopName(value.type) && (
        <div className="flex flex-col gap-1.5">
          <Input
            placeholder={
              value.type === "PARKING"
                ? t("parkingNamePlaceholder")
                : value.type === "CROSSING"
                  ? t("crossingNamePlaceholder")
                  : t("namePlaceholder")
            }
            value={value.name}
            onChange={(e) => set("name", e.target.value)}
          />
          {presets.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {presets.map((key) => (
              <button
                key={key}
                type="button"
                className="px-2 py-0.5 text-[11px] rounded border hover:bg-accent transition-colors"
                onClick={() => set("name", tPreset(key))}
              >
                {tPreset(key)}
              </button>
            ))}
          </div>
          )}
        </div>
      )}

      <Textarea
        placeholder={t("addressPlaceholder")}
        value={value.address}
        onChange={(e) => set("address", e.target.value)}
        rows={2}
        className="resize-none"
      />
      <div className="flex items-center gap-2">
        <Input
          placeholder={t("refPlaceholder")}
          value={value.ref}
          onChange={(e) => set("ref", e.target.value)}
          className="w-36"
        />
        <Input
          placeholder={t("coordsPlaceholder")}
          value={value.coords}
          onChange={(e) => set("coords", e.target.value)}
          className="flex-1"
        />
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          disabled={!value.coords}
          onClick={() => navigator.clipboard.writeText(value.coords)}
          title={t("copyCoords")}
        >
          <Copy className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          disabled={!value.coords}
          onClick={() =>
            openExternal(`https://www.google.com/maps?q=${value.coords}`)
          }
          title={t("openInMaps")}
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          type="date"
          value={value.windowDate}
          onChange={(e) => set("windowDate", e.target.value)}
          aria-label={t("date")}
          className="w-[132px] h-8 text-xs px-2"
        />
        <TimeInput24
          value={value.windowStart}
          onChange={(v) => set("windowStart", v)}
          ariaLabel={t("from")}
          className="w-[64px] h-8 text-xs px-2 text-center"
        />
        <span className="text-muted-foreground text-xs">–</span>
        <TimeInput24
          value={value.windowEnd}
          onChange={(v) => set("windowEnd", v)}
          ariaLabel={t("to")}
          className="w-[64px] h-8 text-xs px-2 text-center"
        />
        {/* A parking runs overnight: the day it ends ("" = the same day). */}
        {value.type === "PARKING" && (
          <Input
            type="date"
            value={value.windowEndDate ?? ""}
            min={value.windowDate || undefined}
            onChange={(e) => set("windowEndDate", e.target.value)}
            aria-label={t("endDate")}
            title={t("endDate")}
            className="w-[132px] h-8 text-xs px-2"
          />
        )}
      </div>
      <HourScale
        start={value.windowStart}
        end={value.windowEnd}
        onChange={(start, end) =>
          onChange({ ...value, windowStart: start, windowEnd: end })
        }
      />
    </div>
  );
}
