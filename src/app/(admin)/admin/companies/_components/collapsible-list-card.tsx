"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/**
 * A card whose list is collapsed behind a header toggle and filtered by a
 * search box. The header shows the title + count so the page stays compact;
 * clicking expands it and reveals the search + the list. `children` is a
 * render-prop given the live query so each caller filters its own rows.
 */
export function CollapsibleListCard({
  icon,
  title,
  count,
  defaultOpen = false,
  searchPlaceholder,
  children,
}: {
  icon?: ReactNode;
  title: string;
  count?: number;
  defaultOpen?: boolean;
  searchPlaceholder: string;
  children: (query: string) => ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [query, setQuery] = useState("");

  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 rounded-xl p-6 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-2 text-base font-semibold">
          {icon}
          {title}
          {count !== undefined && (
            <span className="text-sm font-normal text-muted-foreground">
              ({count})
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div className="flex flex-col gap-3 px-6 pb-6">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="pl-8"
            />
          </div>
          {children(query.trim().toLowerCase())}
        </div>
      )}
    </Card>
  );
}
