"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { fullName } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Manager } from "@/hooks/use-managers";
import type { BoardTruck } from "@/lib/planner";
import { truckStats } from "@/lib/planner-scope";

/** "2 вільні", "1 запізнюється": what needs an eye among these trucks. */
export function TruckStats({ trucks }: { trucks: BoardTruck[] }) {
  const t = useTranslations("planner.team");
  const { free, late } = truckStats(trucks);
  return (
    <>
      {free > 0 && (
        <span className="shrink-0 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
          {t("free", { count: free })}
        </span>
      )}
      {late > 0 && (
        <span className="shrink-0 rounded-md bg-red-500/12 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:text-red-400">
          {t("late", { count: late })}
        </span>
      )}
    </>
  );
}

/** Teamlead / admin: everyone of the scope, or one manager's trucks. */
export function ManagerPicker({
  allLabel,
  managers,
  meId,
  trucks,
  value,
  onChange,
}: {
  /** The first row: the whole team / all managers. */
  allLabel: string;
  managers: Manager[];
  meId: string | undefined;
  /** Every truck of the scope, for the counts. */
  trucks: BoardTruck[];
  value: string | null;
  onChange: (managerId: string | null) => void;
}) {
  const t = useTranslations("planner.team");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const own = trucks.filter((x) => x.manager?.id === meId);
  const people = [
    ...(meId && own.length > 0 ? [{ id: meId, name: t("me"), trucks: own }] : []),
    ...managers
      .filter((m) => m.id !== meId)
      .map((m) => ({ id: m.id, name: fullName(m), trucks: trucks.filter((x) => x.manager?.id === m.id) }))
      // One who left stays only while trucks are still on them.
      .filter((p) => p.trucks.length > 0 || managers.find((m) => m.id === p.id)?.isActive)
      .sort((a, b) => a.name.localeCompare(b.name)),
  ];
  const shown = people.filter((p) => p.name.toLowerCase().includes(q));
  const current = people.find((p) => p.id === value);

  const pick = (id: string | null) => {
    onChange(id);
    setOpen(false);
    setQuery("");
  };
  const row = (id: string | null, name: string, of: BoardTruck[]) => (
    <CommandItem key={id ?? "all"} value={id ?? "all"} onSelect={() => pick(id)}>
      <Check className={cn("h-4 w-4 shrink-0", value === id ? "opacity-100" : "opacity-0")} aria-hidden="true" />
      <span className="truncate">{name}</span>
      <span className="mr-auto shrink-0 text-xs text-muted-foreground tabular-nums">{of.length}</span>
      <TruckStats trucks={of} />
    </CommandItem>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" role="combobox" aria-expanded={open} aria-label={t("pick")} className="max-w-60 font-medium">
          <span className="truncate">{current?.name ?? allLabel}</span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder={t("search")} value={query} onValueChange={setQuery} className="h-9" />
          <CommandList>
            {q && shown.length === 0 && <CommandEmpty>{t("notFound")}</CommandEmpty>}
            <CommandGroup>
              {!q && row(null, allLabel, trucks)}
              {shown.map((p) => row(p.id, p.name, p.trucks))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
