"use client";

import { useState } from "react";
import {
  Pencil,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Hash,
  Clock,
  Loader2,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { fullName } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { OnlineDot } from "@/components/online-dot";
import { CopyText } from "@/components/copy-text";
import { cn } from "@/lib/utils";
import {
  useUpdateTripStatus,
  useDeleteTrip,
  useRestoreTrip,
  TRIP_STATUS_COLORS,
  type Trip,
  type StopType,
} from "@/hooks/use-trips";
import { useAuthStore } from "@/store/auth";
import { useConfirm } from "@/components/confirm-dialog";
import { TRIP_STAGES, tripStage, type TripStage } from "@/lib/trip-stage";
import { stopTypeColor } from "./stop-row";
import { TripEditForm } from "./trip-edit-form";
import { ReassignTruckButton } from "./reassign-truck-dialog";
import { CoordsCell } from "./coords-cell";
import { TripOrderButton } from "./order-import";
import { TripFinanceSection } from "./trip-finance";
import { ConditionChips } from "./conditions";
import {
  stopDotClass,
  stopLabel as stopLabelOf,
} from "@/lib/stop-types";
import {
  shortenTripTitle,
  formatStopWindow,
} from "./utils";

/** Fill colour for the numbered timeline dot, matching stopTypeColor's hue. */
const stopDotBg = (type: StopType): string => stopDotClass(type);

export function TripInfoCard({
  trip,
  truckId,
  docsCount,
  onDocsClick,
  defaultExpanded = false,
}: {
  trip: Trip;
  truckId: string;
  docsCount?: number;
  onDocsClick?: () => void;
  /** Open with the details shown (the planner's Task tab). */
  defaultExpanded?: boolean;
}) {
  const t = useTranslations("truckPanel.trips");
  const tStatus = useTranslations("common.tripStatus");
  const tStopType = useTranslations("common.stopType");
  const tActions = useTranslations("common.actions");
  const tTrips = useTranslations("trips");
  const updateStatus = useUpdateTripStatus(truckId);
  const deleteTrip = useDeleteTrip();
  const restoreTrip = useRestoreTrip();
  const isDeleted = !!trip.deletedAt;
  const confirm = useConfirm();
  const role = useAuthStore((s) => s.user?.role);
  const userId = useAuthStore((s) => s.user?.id);
  // Mirrors what the backend enforces: teamleads and admins may delete any
  // trip, a manager only those of a truck they currently hold. Showing it
  // any wider would offer an action that comes back as Forbidden.
  const canDelete =
    role === "ADMIN" ||
    role === "TEAMLEAD" ||
    (role === "MANAGER" && trip.truck?.managerId === userId);
  // Перепризначення — спільна дія менеджерів і тімлідів, не привʼязана до
  // того, хто веде рейс: перецеп трапляється в дорозі, і розбирається з ним
  // той, хто на місці.
  const canReassign =
    role === "ADMIN" || role === "TEAMLEAD" || role === "MANAGER";
  const [editing, setEditing] = useState(false);
  const [collapsed, setCollapsed] = useState(!defaultExpanded);

  const isEdited = trip.updatedAt !== trip.createdAt;
  // stops приходять із бекенду вже відсортовані за order (єдиний маршрут).
  const stops = trip.stops;

  const stopLabel = (s: Trip["stops"][number]): string =>
    stopLabelOf(s, (tp) => tStopType(tp));

  async function handleRestore() {
    try {
      await restoreTrip.mutateAsync(trip.id);
      toast.success(tTrips("restoreSuccess"));
    } catch {
      toast.error(tTrips("restoreError"));
    }
  }

  async function handleDelete() {
    const ok = await confirm({
      title: tTrips("deleteConfirm", { title: trip.title }),
      description: tTrips("deleteConfirmDesc"),
      confirmText: tActions("delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteTrip.mutateAsync(trip.id);
      toast.success(tTrips("deleteSuccess"));
    } catch {
      toast.error(tTrips("deleteError"));
    }
  }

  return (
    <>
      <div
        className="rounded-[18px] border bg-card shadow-[0_1px_3px_rgba(16,24,40,0.06)] px-3 py-1.5 md:px-4 md:py-3 flex flex-col gap-2 md:gap-3 cursor-pointer select-none"
        onClick={() => setCollapsed((c) => !c)}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                "font-normal text-xs md:font-semibold md:text-sm truncate",
                isDeleted && "line-through text-muted-foreground",
              )}
            >
              {shortenTripTitle(trip.title)}
              {trip.orderNumber && (
                <span className="text-muted-foreground font-normal">
                  {" "}
                  ·{" "}
                  <CopyText value={trip.orderNumber}>
                    #{trip.orderNumber}
                  </CopyText>
                </span>
              )}
            </span>
            {fullName(trip.driver) && (
              <span className="shrink-0 flex items-center gap-1 text-[10px] text-muted-foreground max-[373px]:hidden">
                <OnlineDot user={trip.driver} />
                {fullName(trip.driver)}
              </span>
            )}
            {isEdited && (
              <span className="shrink-0 text-[11px] font-medium text-secondary-foreground bg-secondary rounded-full px-2 py-0.5 max-[373px]:hidden">
                {t("edited")}
              </span>
            )}
            {onDocsClick !== undefined && (
              <button
                className="shrink-0 flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
                onClick={(e) => {
                  e.stopPropagation();
                  onDocsClick();
                }}
                title={t("tripDocuments")}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {!!docsCount && (
                  <span className="text-[10px]">{docsCount}</span>
                )}
              </button>
            )}
            {!isDeleted && <TripOrderButton tripId={trip.id} />}
          </div>
          <div className="flex items-center gap-1">
            <div
              className="flex items-center gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              {isDeleted ? (
                <>
                  <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                    {tTrips("deletedBadge")}
                  </span>
                  {canDelete && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-xs mr-3"
                      disabled={restoreTrip.isPending}
                      onClick={handleRestore}
                    >
                      {restoreTrip.isPending ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        tTrips("restore")
                      )}
                    </Button>
                  )}
                </>
              ) : (
                <>
              <Select
                value={tripStage(trip)}
                onValueChange={(v) =>
                  updateStatus.mutate({ id: trip.id, stage: v as TripStage })
                }
              >
                {/* The status pill is the trigger: the select's own chevron
                    sits inside it, in the status colour. */}
                <span
                  className={cn(
                    "inline-flex rounded-full",
                    TRIP_STATUS_COLORS[tripStage(trip)],
                  )}
                >
                  <SelectTrigger className="h-6 w-auto gap-1 rounded-full border-0 bg-transparent px-2.5 py-0 text-xs font-semibold shadow-none focus:ring-0 data-[size=default]:h-6 dark:bg-transparent dark:hover:bg-transparent [&_svg]:!text-current [&_svg]:opacity-80">
                    {tStatus(tripStage(trip))}
                  </SelectTrigger>
                </span>
                <SelectContent>
                  {TRIP_STAGES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {tStatus(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {canReassign && <ReassignTruckButton trip={trip} />}
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => setEditing(true)}
                title={t("editTripInfo")}
              >
                <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
              </Button>
              {/* Deleting hides the trip together with its chat and documents,
                  so it sits behind a kebab rather than beside the pencil. */}
              {canDelete && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="group/del h-6 w-6 mr-3 hover:bg-destructive/10"
                  title={tActions("delete")}
                  aria-label={tActions("delete")}
                  disabled={deleteTrip.isPending}
                  onClick={handleDelete}
                >
                  {deleteTrip.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5 text-muted-foreground group-hover/del:text-destructive" />
                  )}
                </Button>
              )}
                </>
              )}
            </div>
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
            )}
          </div>
        </div>

        {!collapsed && (
          <div
            className="flex cursor-auto select-text flex-col gap-3 md:flex-row md:gap-6"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Vertical timeline — stops in route order, newest journey reads
                straight down. Numbered colour dots connected by a rail. */}
            <div className="flex flex-col md:min-w-0 md:flex-1">
              {stops.map((s, i) => {
                const isLast = i === stops.length - 1;
                return (
                  <div key={s.id} className="flex gap-2.5">
                    <div className="flex flex-col items-center">
                      <span
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white",
                          stopDotBg(s.type),
                        )}
                      >
                        {i + 1}
                      </span>
                      {!isLast && (
                        <span className="my-0.5 w-px flex-1 bg-border" />
                      )}
                    </div>
                    <div
                      className={cn(
                        "flex min-w-0 flex-col gap-0.5 text-xs text-muted-foreground",
                        !isLast && "pb-3",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "min-w-[7rem] shrink-0 font-medium",
                            stopTypeColor(s.type),
                          )}
                        >
                          {stopLabel(s)}
                        </span>
                        {formatStopWindow(s) && (
                          <span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
                            <Clock className="h-3 w-3" /> {formatStopWindow(s)}
                          </span>
                        )}
                      </div>
                      {s.address && (
                        <span className="break-words">{s.address}</span>
                      )}
                      {s.ref && (
                        <span className="flex items-center gap-1">
                          <Hash className="h-3 w-3" /> {t("refLabel")}: {s.ref}
                        </span>
                      )}
                      {s.coords && (
                        <div className="mt-1">
                          <CoordsCell coords={s.coords} />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-col gap-2 border-t pt-2 md:w-1/3 md:shrink-0 md:border-l md:border-t-0 md:pl-4 md:pt-0">
              <ConditionChips conditions={trip.conditions} />
              {trip.notes && (
                <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">
                  {trip.notes}
                </p>
              )}
              <TripFinanceSection tripId={trip.id} />
            </div>
          </div>
        )}
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto flex flex-col gap-3">
          <DialogHeader>
            <DialogTitle>{t("editTripInfo")}</DialogTitle>
          </DialogHeader>
          <TripEditForm trip={trip} truckId={truckId} onClose={() => setEditing(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
