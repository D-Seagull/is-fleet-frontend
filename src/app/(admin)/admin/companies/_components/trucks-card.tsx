"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { defaultPeriod, useCompanyTrucks } from "@/hooks/use-admin-billing";
import { CollapsibleListCard } from "./collapsible-list-card";
import { AdminId } from "@/components/admin-id";

const name = (p: { firstName: string; lastName: string | null } | null) =>
  p ? `${p.firstName} ${p.lastName ?? ""}`.trim() : "—";

/** Company trucks: active / inactive and trips in a chosen period. */
export function TrucksCard({ companyId }: { companyId: string }) {
  const t = useTranslations("admin.trucks");
  const [period, setPeriod] = useState(defaultPeriod);
  const { data, isLoading } = useCompanyTrucks(
    companyId,
    period.from,
    period.to,
  );

  return (
    <CollapsibleListCard
      icon={<Truck className="h-4 w-4" />}
      title={t("title")}
      count={data?.trucks.length}
      searchPlaceholder={t("searchPlaceholder")}
    >
      {(q) => {
        const trucks = (data?.trucks ?? []).filter(
          (tr) =>
            !q ||
            [tr.id, tr.plate, name(tr.driver), name(tr.manager)]
              .join(" ")
              .toLowerCase()
              .includes(q),
        );
        return (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {data && (
                <span className="mr-auto">
                  {t("summary", { active: data.active, inactive: data.inactive })}
                </span>
              )}
              <Input
                type="date"
                className="w-40"
                value={period.from}
                max={period.to}
                onChange={(e) =>
                  e.target.value &&
                  setPeriod((p) => ({ ...p, from: e.target.value }))
                }
              />
              –
              <Input
                type="date"
                className="w-40"
                value={period.to}
                min={period.from}
                onChange={(e) =>
                  e.target.value &&
                  setPeriod((p) => ({ ...p, to: e.target.value }))
                }
              />
            </div>

            {isLoading || !data ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : data.trucks.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t("empty")}
              </p>
            ) : trucks.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t("noResults")}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("colPlate")}</TableHead>
                      <TableHead>{t("colId")}</TableHead>
                      <TableHead>{t("colStatus")}</TableHead>
                      <TableHead>{t("colDriver")}</TableHead>
                      <TableHead>{t("colManager")}</TableHead>
                      <TableHead className="text-right">{t("colTrips")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trucks.map((tr) => (
                <TableRow key={tr.id}>
                  <TableCell className="font-medium">{tr.plate}</TableCell>
                  <TableCell>
                    <AdminId id={tr.id} />
                  </TableCell>
                  <TableCell>
                    {tr.isActive ? (
                      <Badge
                        variant="outline"
                        className="border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      >
                        {t("active")}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground">
                        {t("inactive")}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{name(tr.driver)}</TableCell>
                  <TableCell>{name(tr.manager)}</TableCell>
                  <TableCell className="text-right font-medium">
                    {tr.trips}
                  </TableCell>
                </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        );
      }}
    </CollapsibleListCard>
  );
}
