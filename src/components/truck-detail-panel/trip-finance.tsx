"use client";

import { useState } from "react";
import { Loader2, Lock, Pencil, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  useSaveTripFinance,
  useTripFinance,
  type OrderFinance,
  type TripFinanceData,
} from "@/hooks/use-order-import";

/** The form keeps strings (what the inputs hold); the API takes numbers / null. */
export interface FinanceFormData {
  freightRate: string;
  currency: string;
  loadedKm: string;
  emptyKm: string;
  tolls: string;
  salePrice: string;
}

export const emptyFinance = (): FinanceFormData => ({
  freightRate: "",
  currency: "EUR",
  loadedKm: "",
  emptyKm: "",
  tolls: "",
  salePrice: "",
});

const str = (v: number | null | undefined) =>
  v === null || v === undefined ? "" : String(v);

export function financeToForm(
  f: OrderFinance | null | undefined,
): FinanceFormData {
  return {
    freightRate: str(f?.freightRate),
    currency: f?.currency || "EUR",
    loadedKm: str(f?.loadedKm),
    emptyKm: str(f?.emptyKm),
    tolls: str(f?.tolls),
    salePrice: str(f?.salePrice),
  };
}

/** "1 451,30" / "1451.30" → 1451.3; blank or junk → null. */
function num(v: string, whole = false): number | null {
  const clean = v.replace(/\s/g, "").replace(",", ".");
  if (!clean) return null;
  const n = Number(clean);
  if (!Number.isFinite(n) || n < 0) return null;
  return whole ? Math.round(n) : Math.round(n * 100) / 100;
}

export function financePayload(f: FinanceFormData): OrderFinance {
  const currency = f.currency.trim().toUpperCase();
  return {
    freightRate: num(f.freightRate),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : null,
    loadedKm: num(f.loadedKm, true),
    emptyKm: num(f.emptyKm, true),
    tolls: num(f.tolls),
    salePrice: num(f.salePrice),
  };
}

/** Anything worth saving (a currency alone is not). */
export function hasFinance(f: FinanceFormData): boolean {
  const p = financePayload(f);
  return [p.freightRate, p.loadedKm, p.emptyKm, p.tolls, p.salePrice].some(
    (v) => v !== null,
  );
}

/** Sale price − carrier rate, when both are set (same currency). */
export function margin(f: Pick<OrderFinance, "freightRate" | "salePrice">): number | null {
  if (f.salePrice == null || f.freightRate == null) return null;
  return Math.round((f.salePrice - f.freightRate) * 100) / 100;
}

/** A labelled input with its unit inside, on the right ("EUR", "км"). */
function Field({
  label,
  unit,
  children,
}: {
  label: string;
  unit?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="truncate text-[11px] text-muted-foreground" title={label}>
        {label}
      </span>
      <span className="relative flex">
        {children}
        {unit && (
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">
            {unit}
          </span>
        )}
      </span>
    </label>
  );
}

/**
 * Money and distance of a trip, two even rows: prices (carrier rate with its
 * currency, sale price, margin) and kilometres + tolls. Three columns where
 * the box is wide enough, one under another in a narrow side column.
 */
export function FinanceFields({
  value,
  onChange,
}: {
  value: FinanceFormData;
  onChange: (v: FinanceFormData) => void;
}) {
  const t = useTranslations("truckPanel.finance");
  const set =
    (key: keyof FinanceFormData) => (e: React.ChangeEvent<HTMLInputElement>) =>
      onChange({ ...value, [key]: e.target.value });
  const cur = value.currency.trim().toUpperCase();
  const num = "h-9 pr-12 text-right tabular-nums";
  return (
    <div className="@container flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Label>{t("title")}</Label>
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Lock className="h-3 w-3" />
          {t("managersOnly")}
        </span>
        {/* One currency for every amount of the trip. */}
        <label className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
          {t("currency")}
          <Input
            className="h-7 w-14 px-1 text-center text-xs uppercase"
            maxLength={3}
            value={value.currency}
            onChange={set("currency")}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-2 @xs:grid-cols-3">
        <Field label={t("freightRate")} unit={cur}>
          <Input inputMode="decimal" className={num} value={value.freightRate} onChange={set("freightRate")} />
        </Field>
        <Field label={t("salePrice")} unit={cur}>
          <Input inputMode="decimal" className={num} value={value.salePrice} onChange={set("salePrice")} />
        </Field>
        <MarginBox value={value} />
      </div>

      <div className="grid grid-cols-1 gap-2 @xs:grid-cols-3">
        <Field label={t("loadedKm")} unit={t("km")}>
          <Input inputMode="numeric" className={num} value={value.loadedKm} onChange={set("loadedKm")} />
        </Field>
        <Field label={t("emptyKm")} unit={t("km")}>
          <Input inputMode="numeric" className={num} value={value.emptyKm} onChange={set("emptyKm")} />
        </Field>
        <Field label={t("tolls")} unit={cur}>
          <Input inputMode="decimal" className={num} value={value.tolls} onChange={set("tolls")} />
        </Field>
      </div>
    </div>
  );
}

/** The margin as a read-only box the size of an input (hint while not known). */
function MarginBox({ value }: { value: FinanceFormData }) {
  const t = useTranslations("truckPanel.finance");
  const locale = useLocale();
  const m = margin(financePayload(value));
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="truncate text-[11px] text-muted-foreground">{t("margin")}</span>
      <span
        title={m === null ? t("salePriceHint") : undefined}
        className={cn(
          "flex h-9 items-center justify-end rounded-md border border-dashed px-3 text-sm tabular-nums",
          m === null
            ? "text-muted-foreground"
            : m < 0
              ? "border-red-500/40 bg-red-500/5 font-semibold text-red-600 dark:text-red-400"
              : "border-emerald-500/40 bg-emerald-500/5 font-semibold text-emerald-700 dark:text-emerald-400",
        )}
      >
        {m === null
          ? "—"
          : `${m.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${value.currency.trim().toUpperCase()}`}
      </span>
    </div>
  );
}

/** Read-only line: "1 451,30 EUR · 1264 km + 240 empty · tolls 368,42". */
function summary(
  f: TripFinanceData,
  locale: string,
  t: ReturnType<typeof useTranslations>,
): string {
  const money = (v: number) =>
    v.toLocaleString(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const parts: string[] = [];
  if (f.freightRate !== null)
    parts.push(`${money(f.freightRate)} ${f.currency ?? ""}`.trim());
  if (f.loadedKm !== null || f.emptyKm !== null) {
    const km = [
      f.loadedKm !== null ? t("kmLoaded", { km: f.loadedKm }) : null,
      f.emptyKm !== null ? t("kmEmpty", { km: f.emptyKm }) : null,
    ].filter(Boolean);
    parts.push(km.join(" + "));
  }
  if (f.tolls !== null) parts.push(t("tollsValue", { value: money(f.tolls) }));
  if (f.salePrice != null) {
    parts.push(t("saleValue", { value: money(f.salePrice) }));
    const m = margin(f);
    if (m !== null) parts.push(t("marginValue", { value: money(m), currency: f.currency ?? "" }));
  }
  return parts.join(" · ");
}

/** The trip card's money line (managers only): view, add or edit. */
export function TripFinanceSection({ tripId }: { tripId: string }) {
  const t = useTranslations("truckPanel.finance");
  const tActions = useTranslations("common.actions");
  const locale = useLocale();
  const { data, isLoading } = useTripFinance(tripId);
  const save = useSaveTripFinance(tripId);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FinanceFormData>(emptyFinance());

  if (isLoading) return null;

  const line = data ? summary(data, locale, t) : "";

  if (editing) {
    return (
      <div className="flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
        <FinanceFields value={form} onChange={setForm} />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            {tActions("cancel")}
          </Button>
          <Button
            size="sm"
            disabled={save.isPending}
            onClick={async () => {
              try {
                await save.mutateAsync(financePayload(form));
                setEditing(false);
              } catch {
                toast.error(t("saveFailed"));
              }
            }}
          >
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {tActions("save")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex items-start gap-1.5 text-xs text-muted-foreground"
      onClick={(e) => e.stopPropagation()}
    >
      <Lock className="mt-0.5 h-3 w-3 shrink-0" />
      {line ? (
        <span className="min-w-0 flex-1 break-words">{line}</span>
      ) : (
        <span className="min-w-0 flex-1">{t("none")}</span>
      )}
      <button
        className="shrink-0 rounded p-0.5 hover:bg-muted hover:text-foreground"
        onClick={() => {
          setForm(financeToForm(data));
          setEditing(true);
        }}
        title={line ? t("edit") : t("add")}
      >
        {line ? <Pencil className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
      </button>
    </div>
  );
}
