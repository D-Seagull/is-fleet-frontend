"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { SquareKanban, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePlannerBoard } from "@/hooks/use-planner";
import { useUnreadSummary } from "@/hooks/use-unread";
import { useDmUnreadSummary } from "@/hooks/use-dm-unread";
import { useSidebar } from "@/components/ui/sidebar";
import { PageSearch } from "@/components/page-search";
import { TruckCard } from "@/components/planner/truck-card";
import { TruckDetailPanel } from "@/components/truck-detail-panel";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { BOARD_COLUMNS, groupBoard, type BoardColumn, type BoardScope, type BoardTruck } from "@/lib/planner";

const COLUMN_DOT: Record<BoardColumn, string> = {
  FREE: "bg-slate-500",
  LOADING: "bg-orange-500",
  UNLOADING: "bg-purple-500",
  PLANNED: "bg-blue-500",
};

export default function PlannerPage() {
  const t = useTranslations("planner");
  const router = useRouter();
  const { isMobile } = useSidebar();
  const [scope, setScope] = useState<BoardScope>("my");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const { data: board, isLoading } = usePlannerBoard(scope);
  const { data: unreadSummary } = useUnreadSummary();
  const { data: dmUnread } = useDmUnreadSummary();

  // Unread per truck, as on My Trucks: the live trip's chat, or — no trip —
  // the direct messages with its driver.
  const unreadOf = useMemo(() => {
    const byTruck = new Map((unreadSummary?.items ?? []).map((i) => [i.truckId, i]));
    const byPeer = new Map((dmUnread?.items ?? []).map((c) => [c.user.id, c.unreadCount]));
    return (truck: BoardTruck) =>
      truck.trip
        ? (byTruck.get(truck.id)?.tripUnread?.[truck.trip.id] ?? 0)
        : truck.driver
          ? (byPeer.get(truck.driver.id) ?? 0)
          : 0;
  }, [unreadSummary, dmUnread]);

  const columns = useMemo(
    () => groupBoard(board?.trucks ?? [], query, unreadOf),
    [board, query, unreadOf],
  );

  function open(truck: BoardTruck) {
    if (isMobile) router.push(`/trucks/${truck.id}`);
    else setOpenId(truck.id);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3 shrink-0">
        <h1 className="flex items-center gap-2 font-semibold">
          <SquareKanban className="h-4 w-4" />
          {t("title")}
        </h1>
        <div
          role="group"
          aria-label={t("scopeLabel")}
          className="flex rounded-lg border bg-muted p-0.5"
        >
          {(["my", "all"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setScope(s)}
              aria-pressed={scope === s}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                scope === s ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(s === "my" ? "scopeMy" : "scopeAll")}
            </button>
          ))}
        </div>
        <PageSearch
          value={query}
          onChange={setQuery}
          placeholder={t("searchPlaceholder")}
          className="sm:ml-auto"
        />
      </div>

      {isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (board?.trucks.length ?? 0) === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t(scope === "my" ? "emptyMy" : "emptyAll")}
        </p>
      ) : (
        <div className="flex-1 overflow-auto p-4">
          <div className="grid min-w-[720px] grid-cols-4 gap-3 items-start">
            {BOARD_COLUMNS.map((col) => (
              <section
                key={col}
                aria-label={t(`columns.${col}`)}
                className="flex flex-col gap-2.5 rounded-xl bg-muted/70 p-2.5"
              >
                <h2 className="flex items-center gap-2 px-1 text-sm font-semibold">
                  <span className={cn("h-2.5 w-2.5 rounded-full", COLUMN_DOT[col])} aria-hidden="true" />
                  {t(`columns.${col}`)}
                  <span className="rounded-full bg-background px-2 text-xs font-normal text-muted-foreground">
                    {columns[col].length}
                  </span>
                </h2>
                {columns[col].length === 0 ? (
                  <p className="px-1 py-3 text-xs text-muted-foreground">{t("emptyColumn")}</p>
                ) : (
                  columns[col].map((truck) => (
                    <TruckCard
                      key={truck.id}
                      truck={truck}
                      now={board!.now}
                      unread={unreadOf(truck)}
                      selected={truck.id === openId}
                      onOpen={() => open(truck)}
                    />
                  ))
                )}
              </section>
            ))}
          </div>
        </div>
      )}

      <Sheet open={!!openId} onOpenChange={(v) => !v && setOpenId(null)}>
        <SheetContent side="right" className="w-full p-0 sm:max-w-[min(760px,90vw)]">
          <SheetTitle className="sr-only">{t("truckPanel")}</SheetTitle>
          {openId && <TruckDetailPanel key={openId} truckId={openId} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}
