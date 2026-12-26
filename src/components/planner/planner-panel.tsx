"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ExternalLink, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LicensePlate } from "@/components/license-plate";
import { ChatTab } from "@/components/truck-detail-panel/chat-tab";
import { TripEditForm } from "@/components/truck-detail-panel/trip-edit-form";
import { DayPlanTab } from "@/components/planner/day-plan-tab";
import { StatusRail } from "@/components/planner/status-rail";
import { useTripsByTruck } from "@/hooks/use-trips";
import { useAuthStore } from "@/store/auth";
import { fullName } from "@/lib/format";
import type { ParkingDraft } from "@/lib/day-plan";
import type { BoardTruck } from "@/lib/planner";

export type PlannerTab = "chat" | "task" | "plan";

/**
 * The side panel of a board card: the trip chat (or the driver's DMs when
 * there is no trip), the task (the editor of the current trip or the picked one, or a new one) and the day
 * plan. The full truck panel stays one click away.
 */
export function PlannerPanel({
  truck,
  today,
  date,
  tripId,
  initialTab,
  withParkings,
  onNewTask,
  onOpenTruck,
}: {
  truck: BoardTruck;
  today: string;
  /** The day the "План на день" tab opens on (the calendar's cell). */
  date?: string;
  /** The trip to edit in "Завдання" (a calendar bar) instead of the current one. */
  tripId?: string;
  initialTab?: PlannerTab;
  /** Parkings picked on the map, for the day plan. */
  withParkings?: ParkingDraft[];
  /** Idle truck: open the new-task form. */
  onNewTask: () => void;
  /** Open the full truck panel (documents, alarms, info…). */
  onOpenTruck: () => void;
}) {
  const t = useTranslations("planner");
  const tPanel = useTranslations("truckPanel.tabs");
  const tStatus = useTranslations("common.tripStatus");
  const me = useAuthStore((s) => s.user);
  const { data: trips = [], isLoading } = useTripsByTruck(truck.id);
  const trip = trips.find((x) => x.id === truck.trip?.id) ?? null;
  const stops = useMemo(
    () => [...(trip?.stops ?? [])].sort((a, b) => a.order - b.order),
    [trip],
  );

  const taskId = tripId ?? truck.trip?.id;
  const task = trips.find((x) => x.id === taskId && !x.deletedAt) ?? null;

  // Same rules as the truck panel and the server.
  const canChat =
    me?.role === "ADMIN" ||
    truck.manager?.id === me?.id ||
    trips.some((x) => x.managerId === me?.id && !x.deletedAt);
  const canPlan =
    (me?.role === "ADMIN" ||
      me?.role === "TEAMLEAD" ||
      truck.manager?.id === me?.id);
  const fallback: PlannerTab = canPlan ? "plan" : "task";
  const [tab, setTab] = useState<PlannerTab>(() => {
    const want = initialTab ?? "chat";
    if (want === "chat" && !canChat) return fallback;
    if (want === "plan" && !canPlan) return "task";
    return want;
  });

  return (
    <div className="flex h-full min-h-0">
      {truck.trip && <StatusRail tripId={truck.trip.id} />}
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-col gap-0.5 border-b px-4 pt-4 pb-3 pr-12">
          <div className="flex min-w-0 items-center gap-2">
            <LicensePlate plate={truck.plate} className="shrink-0" />
            <span className="truncate font-semibold">
              {truck.driver ? fullName(truck.driver) : t("noDriver")}
            </span>
          </div>
          <span className="truncate text-xs text-muted-foreground">
            {truck.trip
              ? `${tStatus(truck.trip.status)} · ${truck.trip.title}`
              : t("columns.FREE")}
          </span>
        </div>

        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as PlannerTab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex items-center gap-2 border-b px-4">
            <TabsList className="my-2">
              <TabsTrigger value="chat" disabled={!canChat}>
                {tPanel("chat")}
              </TabsTrigger>
              <TabsTrigger value="task">{t("tabs.task")}</TabsTrigger>
              <TabsTrigger value="plan" disabled={!canPlan}>
                {t("dayPlan.title")}
              </TabsTrigger>
            </TabsList>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto text-xs text-muted-foreground"
              onClick={onOpenTruck}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              {t("tabs.truck")}
            </Button>
          </div>

          <TabsContent
            value="chat"
            className="mt-0 flex min-h-0 flex-1 flex-col px-4 pt-3"
          >
            {canChat && (
              <ChatTab
                truckId={truck.id}
                defaultDriverId={truck.driver?.id}
                initialTripId={truck.trip?.id}
                truckManagerId={truck.manager?.id}
              />
            )}
          </TabsContent>

          <TabsContent
            value="task"
            // Stays mounted: a look at the chat must not lose what is typed.
            forceMount
            className="mt-0 min-h-0 flex-1 overflow-y-auto px-4 pt-3 data-[state=inactive]:hidden"
          >
            {task ? (
              <TripEditForm key={task.id} trip={task} truckId={truck.id} inline />
            ) : isLoading ? (
              <div className="flex justify-center py-12">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-12 text-center">
                <p className="text-sm text-muted-foreground">
                  {t("tabs.noTask")}
                </p>
                <Button type="button" onClick={onNewTask}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t("newTask")}
                </Button>
              </div>
            )}
          </TabsContent>

          <TabsContent
            value="plan"
            className="mt-0 min-h-0 flex-1 overflow-y-auto px-4 pt-3"
          >
            {canPlan && (
              <DayPlanTab truck={truck} today={today} initialDate={date} stops={stops} withParkings={withParkings} />
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
