"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { fullName } from "@/lib/format";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { matchesBoardTruck, type BoardTruck } from "@/lib/planner";
import { groupByManager, type PlannerPick } from "@/lib/planner-scope";

type Scope = PlannerPick["scope"];

/**
 * Whose trip the map shows: a narrow list at the right edge. Choosing mine /
 * all here is the same choice as in the planner's header, which the whole
 * screen map hides.
 */
export function MapTruckMenu({
  trucks,
  truck,
  onPick,
  scopes,
  scope,
  onScope,
  meId,
}: {
  trucks: BoardTruck[];
  /** null = a route without a truck. */
  truck: BoardTruck | null;
  onPick: (id: string | null) => void;
  /** What this person may choose from. */
  scopes: Scope[];
  scope: Scope;
  onScope: (scope: Scope) => void;
  meId: string | undefined;
}) {
  const t = useTranslations("planner");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const shown = trucks.filter((x) => matchesBoardTruck(x, query));
  const groups = scope === "my" ? [{ id: "my", name: null, trucks: shown }] : groupByManager(shown, meId);

  const toggle = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  const pick = (id: string | null) => {
    onPick(id);
    toggle(false);
  };
  const check = (on: boolean) => (
    <Check className={cn("h-4 w-4 shrink-0", !on && "opacity-0")} aria-hidden="true" />
  );

  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${t("map.truck")}: ${truck?.plate ?? t("map.noTruck")}`}
          className="z-10 flex h-9 w-full shrink-0 items-center gap-2 border-b bg-background px-3 text-sm font-medium transition-colors hover:text-primary @4xl:absolute @4xl:top-3 @4xl:right-0 @4xl:w-49 @4xl:rounded-l-lg @4xl:border @4xl:border-r-0 @4xl:shadow-md"
        >
          <Truck className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-left">{truck?.plate ?? t("map.noTruck")}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-(--radix-popover-trigger-width) min-w-49 rounded-r-none p-0">
        {scopes.length > 1 && (
          <div role="group" aria-label={t("scopeLabel")} className="m-1.5 flex rounded-lg border bg-muted p-0.5">
            {scopes.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={s === scope}
                onClick={() => onScope(s)}
                className={cn(
                  "min-w-0 flex-1 truncate rounded-md px-1 py-1 text-xs transition-colors",
                  s === scope ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(s === "my" ? "map.mine" : s === "team" ? "team.scope" : "scopeAll")}
              </button>
            ))}
          </div>
        )}
        <Command shouldFilter={false} className="h-auto">
          <CommandInput placeholder={t("map.findTruck")} value={query} onValueChange={setQuery} />
          <CommandList className="max-h-[min(28rem,calc(var(--radix-popover-content-available-height)-5.5rem))]">
            {query.trim() && shown.length === 0 && <CommandEmpty>{t("team.notFound")}</CommandEmpty>}
            {groups.map((g) => (
              <CommandGroup
                key={g.id ?? "none"}
                heading={scope === "my" ? undefined : (g.name ?? t(g.id === null ? "team.none" : "scopeMy"))}
              >
                {g.trucks.map((x) => (
                  <CommandItem key={x.id} value={x.id} onSelect={() => pick(x.id)}>
                    {check(x.id === truck?.id)}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{x.plate}</span>
                      {x.driver && (
                        <span className="block truncate text-xs text-muted-foreground">{fullName(x.driver)}</span>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            {!query.trim() && (
              <CommandGroup className="border-t">
                <CommandItem value="no-truck" onSelect={() => pick(null)}>
                  {check(!truck)}
                  <span className="min-w-0 flex-1 text-muted-foreground">{t("map.noTruck")}</span>
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
