"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, CalendarDays, Columns3 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useBoardStatusMove, usePlannerBoard, useSetScheduled } from "@/hooks/use-planner";
import { useConfirm } from "@/components/confirm-dialog";
import { NewTripDialog } from "@/components/truck-detail-panel/new-trip-dialog";
import { PlannerPanel, type PlannerTab } from "@/components/planner/planner-panel";
import { useAuthStore } from "@/store/auth";
import { useBoardDrag } from "@/hooks/use-board-drag";
import type { TripStatus } from "@/hooks/use-trips";
import { useUnreadSummary } from "@/hooks/use-unread";
import { useDmUnreadSummary } from "@/hooks/use-dm-unread";
import { useSidebar } from "@/components/ui/sidebar";
import { PageSearch } from "@/components/page-search";
import { TruckCard } from "@/components/planner/truck-card";
import { CalendarView } from "@/components/planner/calendar-view";
import { ReassignTruckDialog } from "@/components/truck-detail-panel/reassign-truck-dialog";
import { TruckDetailPanel } from "@/components/truck-detail-panel";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  BOARD_COLUMNS,
  boardMove,
  groupBoard,
  matchesBoardTruck,
  type BoardColumn,
  type BoardScope,
  type BoardTruck,
} from "@/lib/planner";

const COLUMN_DOT: Record<BoardColumn, string> = {
  FREE: "bg-slate-500",
  LOADING: "bg-orange-500",
  UNLOADING: "bg-purple-500",
  SCHEDULED: "bg-emerald-500",
};

/** A light tint of the column's colour behind its lane. */
const COLUMN_BG: Record<BoardColumn, string> = {
  FREE: "bg-slate-500/[0.07]",
  LOADING: "bg-orange-500/[0.07]",
  UNLOADING: "bg-purple-500/[0.07]",
  SCHEDULED: "bg-emerald-500/[0.08]",
};

/** Where a dragged card can land: a column, or another truck ("truck:<id>"). */
type DropTarget = BoardColumn | `truck:${string}`;

/** Board or calendar, remembered on this device. */
const VIEW_KEY = "planner.view";
type PlannerView = "board" | "calendar";
const readView = (): PlannerView => (localStorage.getItem(VIEW_KEY) === "calendar" ? "calendar" : "board");
const subscribeView = (cb: () => void) => {
  window.addEventListener(VIEW_KEY, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(VIEW_KEY, cb);
    window.removeEventListener("storage", cb);
  };
};
const pickView = (v: PlannerView) => {
  localStorage.setItem(VIEW_KEY, v);
  window.dispatchEvent(new Event(VIEW_KEY));
};

export default function PlannerPage() {
  const t = useTranslations("planner");
  const router = useRouter();
  const { isMobile } = useSidebar();
  const [scope, setScope] = useState<BoardScope>("my");
  // Board or calendar, remembered on this device.
  const view = useSyncExternalStore(subscribeView, readView, () => "board" as const);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const { data: board, isLoading } = usePlannerBoard(scope);
  const { data: unreadSummary } = useUnreadSummary();
  const { data: dmUnread } = useDmUnreadSummary();
  const tStatus = useTranslations("common.tripStatus");
  const confirm = useConfirm();
  const moveStatus = useBoardStatusMove(scope);
  const setScheduled = useSetScheduled(scope);
  // The new-task form, opened for one truck (drop on Planned / "+ task").
  const [taskFor, setTaskFor] = useState<BoardTruck | null>(null);
  // A card dropped on another truck: move its trip there (the trip keeps
  // its status; the reassign dialog handles a busy target).
  const [reassign, setReassign] = useState<{ from: BoardTruck; to: BoardTruck } | null>(null);
  // The side panel of a card (chat / task / day plan), by truck id so it
  // follows the live board.
  const [panel, setPanel] = useState<{ truckId: string; tab: PlannerTab; date?: string } | null>(null);
  const panelTruck = panel ? board?.trucks.find((x) => x.id === panel.truckId) ?? null : null;
  const me = useAuthStore((s) => s.user);
  // A manager plans the trucks they manage; a teamlead / admin any of them
  // (same rule as the server).
  const canPlan = (truck: BoardTruck) =>
    (me?.role === "ADMIN" || me?.role === "TEAMLEAD" || truck.manager?.id === me?.id);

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

  /** A card dropped on another column: new task, or a confirmed status change. */
  const schedule = (truck: BoardTruck, on: boolean) =>
    setScheduled.mutateAsync({ truckId: truck.id, date: board!.now.slice(0, 10), scheduled: on });

  async function drop(truck: BoardTruck, to: BoardColumn) {
    const move = boardMove(truck, to);
    if (!move) return;
    // Into / out of "Запланована": a mark only, the trip stays as it is.
    if (move.kind === "schedule" || move.kind === "unschedule") {
      try {
        await schedule(truck, move.kind === "schedule");
      } catch {
        toast.error(t("move.scheduleFailed"));
      }
      return;
    }
    if (move.kind === "newTask") {
      if (move.unschedule) void schedule(truck, false).catch(() => undefined);
      setTaskFor(truck);
      return;
    }
    await changeStatus(truck, move.status, move.backward, move.unschedule);
  }

  /** Set the current trip's status (drag or the card badge), after asking. */
  async function changeStatus(truck: BoardTruck, status: TripStatus, backward: boolean, unschedule = false) {
    if (!truck.trip) return;
    const ok = await confirm({
      title: t(status === "DELIVERED" ? "move.finishTitle" : "move.title", {
        plate: truck.plate,
      }),
      description: t(backward ? "move.backDesc" : "move.desc", {
        trip: truck.trip.title,
        status: tStatus(status),
      }),
      confirmText: t(status === "DELIVERED" ? "move.finish" : "move.confirm"),
      destructive: backward,
    });
    if (!ok) return;
    if (unschedule) void schedule(truck, false).catch(() => undefined);
    moveStatus.mutate(
      { truckId: truck.id, tripId: truck.trip.id, status },
      { onError: () => toast.error(t("move.failed")) },
    );
  }

  /** The badge menu: back = earlier in the trip's order. */
  const STATUS_ORDER: TripStatus[] = ["ASSIGNED", "ACCEPTED", "ON_WAY", "ON_SITE", "LOADED", "DELIVERED"];
  const pickStatus = (truck: BoardTruck, status: TripStatus) =>
    void changeStatus(
      truck,
      status,
      !!truck.trip && STATUS_ORDER.indexOf(status) < STATUS_ORDER.indexOf(truck.trip.status),
    );

  // Drag a card to another column, or onto another truck to move its trip
  // there (pointer-based; see useBoardDrag).
  const truckById = (id: string) => board?.trucks.find((x) => x.id === id) ?? null;
  const { dragged, overCol, onPointerDown } = useBoardDrag<BoardTruck, DropTarget>({
    canDrop: (truck, target) => {
      if (target.startsWith("truck:")) {
        const to = truckById(target.slice(6));
        return !!truck.trip && !!to && to.id !== truck.id && !!to.driver;
      }
      return !!boardMove(truck, target as BoardColumn);
    },
    onDrop: (truck, target) => {
      if (target.startsWith("truck:")) {
        const to = truckById(target.slice(6));
        if (to) setReassign({ from: truck, to });
        return;
      }
      void drop(truck, target as BoardColumn);
    },
  });

  function open(truck: BoardTruck, tab: PlannerTab = "chat", date?: string) {
    if (isMobile) router.push(`/trucks/${truck.id}`);
    else setPanel({ truckId: truck.id, tab, date });
  }

  const calendarTrucks = useMemo(
    () => (board?.trucks ?? []).filter((x) => matchesBoardTruck(x, query)),
    [board, query],
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3 shrink-0">
        {/* The sidebar already names the page: the title is for screen readers only. */}
        <h1 className="sr-only">{t("title")}</h1>
        <div role="group" aria-label={t("view.label")} className="flex rounded-lg border bg-muted p-0.5">
          {(["board", "calendar"] as const).map((v) => {
            const Icon = v === "board" ? Columns3 : CalendarDays;
            return (
              <button
                key={v}
                type="button"
                onClick={() => pickView(v)}
                aria-pressed={view === v}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition-colors",
                  view === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {t(`view.${v}`)}
              </button>
            );
          })}
        </div>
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
      ) : view === "calendar" ? (
        <CalendarView
          trucks={calendarTrucks}
          scope={scope}
          today={board!.now.slice(0, 10)}
          canPlan={canPlan}
          onOpenPlan={(truck, date) => open(truck, "plan", date)}
          onOpenTask={(truck) => open(truck, "task")}
        />
      ) : (
        <div className="flex-1 overflow-auto p-4">
          <div className="grid min-h-full min-w-[900px] grid-cols-5 gap-3">
            {BOARD_COLUMNS.map((col) => (
              <section
                key={col}
                aria-label={t(`columns.${col}`)}
                data-board-column={col}
                className={cn(
                  "flex min-h-24 flex-col gap-2.5 self-stretch rounded-xl p-2.5 transition-colors",
                  COLUMN_BG[col],
                  dragged && boardMove(dragged, col) && "ring-1 ring-dashed ring-primary/40",
                  overCol === col && "bg-primary/10 ring-2 ring-primary/60",
                )}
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
                      accent={COLUMN_DOT[col]}
                      key={truck.id}
                      truck={truck}
                      now={board!.now}
                      unread={unreadOf(truck)}
                      selected={truck.id === panel?.truckId || truck.id === openId}
                      dragging={dragged?.id === truck.id}
                      dropTarget={overCol === `truck:${truck.id}`}
                      onOpen={() => open(truck)}
                      onNewTask={!truck.trip ? () => setTaskFor(truck) : undefined}
                      onDayPlan={canPlan(truck) ? () => open(truck, "plan") : undefined}
                      onPointerDown={(e) => onPointerDown(truck, e)}
                      onStatus={(status) => pickStatus(truck, status)}
                    />
                  ))
                )}
              </section>
            ))}
          </div>
        </div>
      )}

      {reassign?.from.trip && (
        <ReassignTruckDialog
          key={`${reassign.from.id}:${reassign.to.id}`}
          trip={{
            id: reassign.from.trip.id,
            title: reassign.from.trip.title,
            truck: { id: reassign.from.id, plate: reassign.from.plate },
          }}
          initialTarget={{ id: reassign.to.id, plate: reassign.to.plate }}
          open
          onOpenChange={(v) => !v && setReassign(null)}
        />
      )}

      {taskFor && (
        <NewTripDialog
          key={taskFor.id}
          truckId={taskFor.id}
          defaultDriverId={taskFor.driver?.id}
          showTrigger={false}
          open
          onOpenChange={(v) => !v && setTaskFor(null)}
          onCreated={() => setTaskFor(null)}
        />
      )}

      <Sheet open={!!panelTruck} onOpenChange={(v) => !v && setPanel(null)}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-[min(620px,94vw)]">
          <SheetTitle className="sr-only">{t("truckPanel")}</SheetTitle>
          {panelTruck && board && (
            <PlannerPanel
              key={`${panelTruck.id}:${panel!.tab}:${panel!.date ?? ""}`}
              truck={panelTruck}
              today={board.now.slice(0, 10)}
              date={panel!.date}
              initialTab={panel!.tab}
              onNewTask={() => setTaskFor(panelTruck)}
              onOpenTruck={() => {
                setPanel(null);
                setOpenId(panelTruck.id);
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      <Sheet open={!!openId} onOpenChange={(v) => !v && setOpenId(null)}>
        <SheetContent side="right" className="w-full p-0 sm:max-w-[min(760px,90vw)]">
          <SheetTitle className="sr-only">{t("truckPanel")}</SheetTitle>
          {openId && <TruckDetailPanel key={openId} truckId={openId} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}
