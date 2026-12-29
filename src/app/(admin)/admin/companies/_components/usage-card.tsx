"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Activity, ChevronDown, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AdminId } from "@/components/admin-id";
import { UserDeleteButton } from "./user-delete-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SILENT_DAYS, useCompanyUsage } from "@/hooks/use-admin-billing";

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-2xl font-semibold">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

/** Pilot evidence for one company: how much the drivers use the product. */
export function UsageCard({ companyId }: { companyId: string }) {
  const t = useTranslations("admin.usage");
  const locale = useLocale();
  const [days, setDays] = useState(30);
  const { data, isLoading } = useCompanyUsage(companyId, days);
  // "Now" is taken once, when the card opens (Date.now() can't run in render).
  const [now] = useState(() => Date.now());

  const silentDays = data?.lastActivityAt
    ? Math.floor((now - new Date(data.lastActivityAt).getTime()) / 86_400_000)
    : null;
  const silent = silentDays === null || silentDays >= SILENT_DAYS;

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Activity className="h-4 w-4" />
          {t("title")}
        </CardTitle>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {t("period")}
          <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
            <SelectTrigger className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[7, 30, 90].map((d) => (
                <SelectItem key={d} value={String(d)}>
                  {t("daysN", { n: d })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isLoading || !data ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat
                label={t("driverStatus")}
                value={
                  data.driverStatusShare === null
                    ? "—"
                    : `${Math.round(data.driverStatusShare * 100)}%`
                }
                sub={t("driverStatusSub", {
                  a: data.driverStatusTrips,
                  b: data.statusTrips,
                })}
              />
              <Stat
                label={t("documents")}
                value={String(data.documents)}
                sub={t("tripsSub", { n: data.trips })}
              />
              <Stat
                label={t("active7d")}
                value={`${data.drivers.activeLast7d} / ${data.drivers.total}`}
              />
              <Stat
                label={t("lastActivity")}
                value={
                  data.lastActivityAt
                    ? new Date(data.lastActivityAt).toLocaleDateString(locale)
                    : "—"
                }
                sub={silent ? t("silent") : undefined}
              />
            </div>
            {data.drivers.neverSignedIn.length > 0 && (
              <NeverSignedInList drivers={data.drivers.neverSignedIn} />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

type NeverDriver = {
  id: string;
  firstName: string;
  lastName: string | null;
  phone: string | null;
};

/** Drivers who never signed in — collapsed by default, filterable by search. */
function NeverSignedInList({ drivers }: { drivers: NeverDriver[] }) {
  const t = useTranslations("admin.usage");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const list = drivers.filter(
    (d) =>
      !q ||
      `${d.id} ${d.firstName} ${d.lastName ?? ""} ${d.phone ?? ""}`
        .toLowerCase()
        .includes(q),
  );

  return (
    <div className="rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex flex-col">
          <span className="text-sm font-medium">
            {t("neverSignedIn", { n: drivers.length })}
          </span>
          <span className="text-xs text-muted-foreground">{t("neverHint")}</span>
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div className="flex flex-col gap-2 border-t p-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("neverSearchPlaceholder")}
              className="pl-8"
            />
          </div>
          {list.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("neverNoResults")}
            </p>
          ) : (
            <ul className="divide-y rounded-md border text-sm">
              {list.map((d) => (
                <li
                  key={d.id}
                  className="flex items-center justify-between gap-3 px-3 py-2"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">
                      {`${d.firstName} ${d.lastName ?? ""}`.trim()}
                    </span>
                    <AdminId id={d.id} />
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="text-muted-foreground tabular-nums">
                      {d.phone ?? "—"}
                    </span>
                    <UserDeleteButton userId={d.id} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
