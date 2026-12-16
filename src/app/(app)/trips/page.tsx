"use client";

import { PageSearch } from "@/components/page-search";
import { CopyText } from "@/components/copy-text";
import { useState, useMemo, Fragment } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { fullName } from "@/lib/format";
import {
  Paperclip,
  MapPin,
  FileText,
  ImageIcon,
  Eye,
  Download,
  ChevronDown,
  ChevronUp,
  Trash2,
  Loader2,
  MoreVertical,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useTrips,
  useDeleteTrip,
  useRestoreTrip,
  tripLoadingDate,
  TRIP_STATUS_COLORS,
  type Trip,
  type TripStatus,
} from "@/hooks/use-trips";
import { openDoc, downloadDoc } from "@/lib/doc-helpers";
import { useDocumentsByTrip } from "@/hooks/use-documents";
import { PhotoGallery } from "@/components/photo-gallery";
import { BackButton } from "@/components/back-button";
import { useAuthStore } from "@/store/auth";
import { useConfirm } from "@/components/confirm-dialog";
import { SortableHead } from "@/components/sortable-head";
import { useTableSort } from "@/lib/use-table-sort";

function StopsCell({ stops }: { stops: Trip["stops"] }) {
  if (stops.length === 0)
    return <span className="text-muted-foreground">—</span>;

  return (
    <div className="flex flex-col gap-0.5 max-w-[260px]">
      {stops.map((stop, i) => (
        <div key={stop.id} className="flex items-start gap-1.5 text-xs">
          <span
            className={`shrink-0 mt-0.5 font-medium ${stop.type === "LOADING" ? "text-blue-500" : "text-orange-500"}`}
          >
            {i + 1}.
          </span>
          <span className="text-muted-foreground truncate">
            {stop.address ?? "—"}
          </span>
        </div>
      ))}
    </div>
  );
}

function DocsDropdown({ trip }: { trip: Trip }) {
  const t = useTranslations("trips");
  // Only rendered for the expanded row, so this is one request on expand.
  // These come with signed URLs (trip.documents don't) — the gallery needs
  // them; deleted / vanished files are left out.
  const { data: docs = [] } = useDocumentsByTrip(trip.id);
  const live = docs.filter((d) => !d.deletedAt && d.signedUrl);
  const photos = live.filter((d) => d.fileType === "PHOTO");
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);

  // Photos open in the gallery, other files in the viewer / new tab.
  const openRow = (doc: (typeof live)[number]) => {
    const i = photos.findIndex((p) => p.id === doc.id);
    if (i >= 0) setGalleryIndex(i);
    else openDoc(doc.id, doc.fileName);
  };

  if (live.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5 py-1">
      <PhotoGallery
        photos={photos}
        startIndex={galleryIndex}
        onClose={() => setGalleryIndex(null)}
        onDownload={(photo) => downloadDoc(photo.id)}
      />
      {live.map((doc) => (
        <div
          key={doc.id}
          className="flex items-center gap-2 rounded px-2 py-1 hover:bg-muted/60 transition-colors"
        >
          {doc.fileType === "PHOTO" ? (
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          <span
            className="flex-1 text-xs truncate cursor-pointer hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              openRow(doc);
            }}
            title={doc.fileName}
          >
            {doc.fileName}
          </span>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={(e) => {
                e.stopPropagation();
                openRow(doc);
              }}
              title={t("docView")}
              className="p-1 rounded hover:bg-muted"
            >
              <Eye className="h-3 w-3 text-muted-foreground" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                downloadDoc(doc.id);
              }}
              title={t("docDownload")}
              className="p-1 rounded hover:bg-muted"
            >
              <Download className="h-3 w-3 text-muted-foreground" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

const COLS = 8;

// Status column sorts in the trip's lifecycle order, not alphabetically.
const TRIP_STATUS_ORDER: TripStatus[] = [
  "ASSIGNED",
  "ACCEPTED",
  "ON_WAY",
  "ON_SITE",
  "LOADED",
  "DELIVERED",
];

export default function TripsPage() {
  const t = useTranslations("trips");
  const tStatus = useTranslations("common.tripStatus");
  const tActions = useTranslations("common.actions");
  const locale = useLocale();
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: trips, isLoading } = useTrips();
  const user = useAuthStore((s) => s.user);
  // Whether the actions column exists at all — drivers never see it.
  const canDelete =
    user?.role === "ADMIN" ||
    user?.role === "TEAMLEAD" ||
    user?.role === "MANAGER";

  // Whether *this* trip may be deleted. Teamleads and admins may delete any;
  // a manager only the trips of a truck they currently hold. Mirrors the rule
  // the backend enforces, so the menu never offers an action that would come
  // back as Forbidden.
  const canDeleteTrip = (trip: Trip) =>
    user?.role === "ADMIN" ||
    user?.role === "TEAMLEAD" ||
    (user?.role === "MANAGER" && trip.truck?.managerId === user.id);
  const confirm = useConfirm();
  const deleteTrip = useDeleteTrip();
  const restoreTrip = useRestoreTrip();

  async function handleRestore(trip: Trip) {
    try {
      await restoreTrip.mutateAsync(trip.id);
      toast.success(t("restoreSuccess"));
    } catch {
      toast.error(t("restoreError"));
    }
  }

  async function handleDelete(trip: Trip) {
    const ok = await confirm({
      title: t("deleteConfirm", { title: trip.title }),
      description: t("deleteConfirmDesc"),
      confirmText: tActions("delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteTrip.mutateAsync(trip.id);
      toast.success(t("deleteSuccess"));
    } catch {
      toast.error(t("deleteError"));
    }
  }

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return trips ?? [];
    return (trips ?? []).filter((t) => {
      if ((t.orderNumber ?? "").toLowerCase().includes(q)) return true;
      if (t.title.toLowerCase().includes(q)) return true;
      if ((t.truck.plate ?? "").toLowerCase().includes(q)) return true;
      if ((fullName(t.driver) || "").toLowerCase().includes(q)) return true;
      if ((fullName(t.manager) || "").toLowerCase().includes(q)) return true;
      if (t.stops.some((s) => (s.address ?? "").toLowerCase().includes(q)))
        return true;
      // Dates: match the created date (ISO "2026-08-15" + the locale-formatted
      // form) and each stop's scheduled window date.
      if (t.createdAt.slice(0, 10).includes(q)) return true;
      if (
        new Date(t.createdAt)
          .toLocaleDateString(locale)
          .toLowerCase()
          .includes(q)
      )
        return true;
      if (t.stops.some((s) => (s.windowDate ?? "").includes(q))) return true;
      return false;
    });
  }, [trips, searchQuery, locale]);

  // Click-to-sort columns (lib/use-table-sort). The trip column sorts by
  // the date it shows: loading date, else created.
  const {
    sorted: sortedTrips,
    sort: tripSort,
    toggle: sortTrips,
  } = useTableSort("trips", filtered, {
    order: (tr) => tr.orderNumber,
    date: (tr) => tripLoadingDate(tr) ?? tr.createdAt.slice(0, 10),
    status: (tr) => TRIP_STATUS_ORDER.indexOf(tr.status),
    truck: (tr) => tr.truck.plate,
    driver: (tr) => fullName(tr.driver),
    manager: (tr) => fullName(tr.manager),
    files: (tr) => tr.documents.length,
  });

  function toggle(tripId: string) {
    setExpandedId((prev) => (prev === tripId ? null : tripId));
  }

  return (
    <div className="flex flex-col p-4 gap-6">
      <div className="flex items-center gap-2">
        <BackButton />
        <h1 className="text-2xl font-bold">{t("title")}</h1>
      </div>

      <div className="flex justify-end">
        <PageSearch
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder={t("searchPlaceholder")}
        />
      </div>

      <div className="rounded-lg border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead column="order" sort={tripSort} onSort={sortTrips} className="hidden sm:table-cell w-[100px]">
                {t("colOrder")}
              </SortableHead>
              <SortableHead column="date" sort={tripSort} onSort={sortTrips} className="w-[160px]">
                {t("colTrip")}
              </SortableHead>
              <SortableHead column="status" sort={tripSort} onSort={sortTrips} className="hidden md:table-cell w-[110px]">
                {t("colStatus")}
              </SortableHead>
              <SortableHead column="truck" sort={tripSort} onSort={sortTrips} className="w-[90px]">
                {t("colTruck")}
              </SortableHead>
              <SortableHead column="driver" sort={tripSort} onSort={sortTrips} className="hidden md:table-cell w-[130px]">
                {t("colDriver")}
              </SortableHead>
              <SortableHead column="manager" sort={tripSort} onSort={sortTrips} className="hidden lg:table-cell w-[130px]">
                {t("colManager")}
              </SortableHead>
              <TableHead className="hidden lg:table-cell">
                <div className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {t("colAddresses")}
                </div>
              </TableHead>
              <TableHead className="w-[60px] text-center">
                <Paperclip className="h-3.5 w-3.5 mx-auto" />
              </TableHead>
              {canDelete && (
                <TableHead className="hidden sm:table-cell w-[48px]" />
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="hidden sm:table-cell">
                    <Skeleton className="h-4 w-4" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-6 w-24 rounded-md" />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <Skeleton className="h-4 w-40" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-16" />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <Skeleton className="h-4 w-28" />
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <Skeleton className="h-4 w-28" />
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <Skeleton className="h-4 w-48" />
                  </TableCell>
                  <TableCell className="text-center">
                    <Skeleton className="h-4 w-4 mx-auto" />
                  </TableCell>
                  {canDelete && (
                    <TableCell className="hidden sm:table-cell">
                      <Skeleton className="h-4 w-4" />
                    </TableCell>
                  )}
                </TableRow>
              ))
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={canDelete ? COLS + 1 : COLS}
                  className="text-center py-12 text-muted-foreground"
                >
                  {searchQuery ? t("emptySearch") : t("empty")}
                </TableCell>
              </TableRow>
            ) : (
              sortedTrips.map((trip) => {
                const isExpanded = expandedId === trip.id;
                const hasDocs = trip.documents.length > 0;
                const loadDate = tripLoadingDate(trip);
                return (
                  <Fragment key={trip.id}>
                    <TableRow
                      className={cn(
                        "align-middle cursor-pointer hover:bg-muted/40 transition-colors",
                        trip.deletedAt && "opacity-60",
                      )}
                      onClick={() => toggle(trip.id)}
                    >
                      {/* Order # — hidden on phones (secondary + searchable) */}
                      <TableCell className="hidden sm:table-cell py-2 md:py-3">
                        {trip.orderNumber ? (
                          <CopyText
                            value={trip.orderNumber}
                            className="font-mono text-xs md:text-sm"
                          />
                        ) : (
                          <span className="text-muted-foreground text-xs md:text-sm">
                            —
                          </span>
                        )}
                      </TableCell>

                      {/* Trip title + date */}
                      <TableCell className="py-2 md:py-3">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span
                            className={cn(
                              "font-medium text-xs md:text-sm leading-tight truncate max-w-[40vw] md:max-w-none",
                              trip.deletedAt && "line-through",
                            )}
                          >
                            {trip.title}
                          </span>
                          <span className="text-[11px] md:text-xs text-muted-foreground">
                            {loadDate
                              ? new Date(
                                  loadDate + "T00:00:00",
                                ).toLocaleDateString(locale)
                              : new Date(trip.createdAt).toLocaleDateString(
                                  locale,
                                )}
                          </span>
                        </div>
                      </TableCell>

                      {/* Status */}
                      <TableCell className="hidden md:table-cell py-3">
                        <Badge
                          variant="outline"
                          className={
                            trip.deletedAt
                              ? "text-muted-foreground"
                              : TRIP_STATUS_COLORS[trip.status]
                          }
                        >
                          {trip.deletedAt
                            ? t("deletedBadge")
                            : tStatus(trip.status)}
                        </Badge>
                      </TableCell>

                      {/* Truck */}
                      <TableCell
                        className="py-2 md:py-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Link
                          href={`/trucks/${trip.truck.id}?tab=info`}
                          className="text-xs md:text-sm hover:underline"
                        >
                          {trip.truck.plate}
                        </Link>
                      </TableCell>

                      {/* Driver */}
                      <TableCell className="hidden md:table-cell py-3">
                        <span className="text-sm">
                          {fullName(trip.driver) || "—"}
                        </span>
                      </TableCell>

                      {/* Manager */}
                      <TableCell className="hidden lg:table-cell py-3">
                        <span className="text-sm">
                          {fullName(trip.manager) || "—"}
                        </span>
                      </TableCell>

                      {/* Addresses */}
                      <TableCell className="hidden lg:table-cell py-3">
                        <StopsCell stops={trip.stops} />
                      </TableCell>

                      {/* Docs toggle */}
                      <TableCell className="py-2 text-center">
                        {hasDocs ? (
                          <div className="flex items-center justify-center gap-1 text-muted-foreground">
                            <Paperclip className="h-3.5 w-3.5" />
                            <span className="text-xs">
                              {trip.documents.length}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">
                            —
                          </span>
                        )}
                      </TableCell>

                      {/* Row actions. Behind a kebab rather than a bare trash
                            icon: deleting a trip hides its whole chat and
                            document history, which is not something to leave
                            one stray click away in a dense table. */}
                        {canDelete && (
                          <TableCell
                            className="hidden sm:table-cell py-2 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canDeleteTrip(trip) && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    aria-label={tActions("more")}
                                    disabled={deleteTrip.isPending}
                                  >
                                    {deleteTrip.isPending ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <MoreVertical className="h-3.5 w-3.5" />
                                    )}
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {trip.deletedAt ? (
                                    <DropdownMenuItem
                                      onClick={() => handleRestore(trip)}
                                    >
                                      {t("restore")}
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem
                                      className="text-destructive"
                                      onClick={() => handleDelete(trip)}
                                    >
                                      <Trash2 className="mr-2 h-4 w-4" />
                                      {tActions("delete")}
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </TableCell>
                        )}
                    </TableRow>

                    {/* Expanded docs row */}
                    {isExpanded && hasDocs && (
                      <TableRow
                        key={`${trip.id}-docs`}
                        className="bg-blue-50/60 dark:bg-blue-950/20 border-l-2 border-l-blue-400/60"
                      >
                        <TableCell
                          colSpan={canDelete ? COLS + 1 : COLS}
                          className="py-0 px-4"
                        >
                          <DocsDropdown trip={trip} />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
