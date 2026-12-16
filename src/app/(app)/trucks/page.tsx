"use client";

import { useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { PageSearch } from "@/components/page-search";
import { fullName } from "@/lib/format";
import {
  Plus,
  Eye,
  Loader2,
  UserPlus,
  UserMinus,
  Copy,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useTrucks,
  useCreateTruck,
  useUpdateTruck,
  useDeactivatedTrucks,
  useActivateTruck,
  useDrivers,
  type TruckStatus,
} from "@/hooks/use-trucks";
import { useAuthStore } from "@/store/auth";
import { BackButton } from "@/components/back-button";
import { SortableHead } from "@/components/sortable-head";
import { LicensePlate } from "@/components/license-plate";
import { useTableSort } from "@/lib/use-table-sort";
import { PersonPicker, driverGroups } from "@/components/person-picker";

const statusColors: Record<TruckStatus, string> = {
  AVAILABLE: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
  ON_TRIP: "bg-blue-500/10 text-blue-600 border-blue-500/20",
  REPAIR: "bg-red-500/10 text-red-600 border-red-500/20",
};


// Status column sorts in workflow order, not alphabetically.
const TRUCK_STATUS_ORDER: TruckStatus[] = ["AVAILABLE", "ON_TRIP", "REPAIR"];

export default function TrucksPage() {
  const t = useTranslations("trucks");
  const tStatus = useTranslations("common.truckStatus");
  const tActions = useTranslations("common.actions");
  const tPicker = useTranslations("common.picker");
  const [searchQuery, setSearchQuery] = useState("");
  // "all" | "none" (no manager) | a manager's id.
  const [managerFilter, setManagerFilter] = useState("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [plate, setPlate] = useState("");
  const [selectedDriverId, setSelectedDriverId] = useState<string>("");
  // Set when the backend refuses a plate that the company already has.
  const [duplicate, setDuplicate] = useState<{
    id: string;
    plate: string;
    isActive: boolean;
  } | null>(null);

  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const isManager = user?.role === "TEAMLEAD" || user?.role === "ADMIN";
  // Взяти/звільнити трак (стати його менеджером) — тімлід, менеджер і адмін.
  const canTakeTruck =
    user?.role === "TEAMLEAD" ||
    user?.role === "MANAGER" ||
    user?.role === "ADMIN";

  const { data: trucks, isLoading } = useTrucks();
  const { data: deactivatedTrucks } = useDeactivatedTrucks();
  const { data: drivers } = useDrivers();
  const createTruck = useCreateTruck();
  const updateTruck = useUpdateTruck();
  const activateTruck = useActivateTruck();

  // Managers that own at least one truck — the filter's options.
  const managerOptions = Array.from(
    new Map(
      (trucks ?? [])
        .filter((tr) => tr.manager)
        .map((tr) => [tr.manager!.id, fullName(tr.manager)]),
    ),
  ).sort((a, b) => a[1].localeCompare(b[1]));
  // A manager who no longer owns a truck must not leave the filter stuck.
  const activeManagerFilter =
    managerFilter === "all" ||
    managerFilter === "none" ||
    managerOptions.some(([id]) => id === managerFilter)
      ? managerFilter
      : "all";

  const filteredTrucks = (trucks ?? []).filter((truck) => {
    if (activeManagerFilter === "none" && truck.managerId) return false;
    if (
      activeManagerFilter !== "all" &&
      activeManagerFilter !== "none" &&
      truck.managerId !== activeManagerFilter
    ) {
      return false;
    }
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      truck.plate.toLowerCase().includes(q) ||
      (fullName(truck.currentDriver)?.toLowerCase().includes(q) ?? false) ||
      (truck.currentDriver?.phone?.includes(searchQuery) ?? false)
    );
  });

  // Click-to-sort columns (lib/use-table-sort).
  const {
    sorted: sortedTrucks,
    sort: truckSort,
    toggle: sortTrucks,
  } = useTableSort("trucks", filteredTrucks, {
    plate: (tr) => tr.plate,
    status: (tr) => TRUCK_STATUS_ORDER.indexOf(tr.status),
    driver: (tr) => fullName(tr.currentDriver),
    manager: (tr) => fullName(tr.manager),
  });

  // Multi-select: copy plates + drivers, or take several trucks at once.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const visibleIds = sortedTrucks.map((tr) => tr.id);
  const selectedTrucks = sortedTrucks.filter((tr) => selected.has(tr.id));
  const allSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(visibleIds));
  }
  const truckLine = (tr: (typeof sortedTrucks)[number]) =>
    [tr.plate, fullName(tr.currentDriver)].filter(Boolean).join(" ");

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    toast.success(t("copied"));
  }

  async function takeSelected() {
    if (!user?.id) return;
    const toTake = selectedTrucks.filter((tr) => tr.managerId !== user.id);
    setBulkBusy(true);
    try {
      await Promise.all(
        toTake.map((tr) =>
          updateTruck.mutateAsync({ id: tr.id, data: { managerId: user.id } }),
        ),
      );
      toast.success(t("takenCount", { count: toTake.length }));
      setSelected(new Set());
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleCreate() {
    if (!plate.trim()) return;
    try {
      await createTruck.mutateAsync({
        plate: plate.trim(),
        ...(selectedDriverId && selectedDriverId !== "none"
          ? { currentDriverId: selectedDriverId }
          : {}),
      });
    } catch (err) {
      // The error filter nests the conflict body under `message`:
      // { statusCode, message: { code, message, truck } }.
      type Dup = {
        code?: string;
        truck?: { id: string; plate: string; isActive: boolean };
      };
      const raw = (
        err as { response?: { data?: Dup & { message?: unknown } } }
      ).response?.data;
      const data = (
        raw && typeof raw.message === "object" && raw.message !== null
          ? raw.message
          : raw
      ) as Dup | undefined;
      if (data?.code === "TRUCK_PLATE_EXISTS" && data.truck) {
        setDuplicate(data.truck);
        return;
      }
      throw err;
    }
    setPlate("");
    setSelectedDriverId("");
    setDialogOpen(false);
  }

  return (
    <div className="flex flex-col p-4 gap-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BackButton />
          <h1 className="text-xl md:text-2xl font-bold truncate">{t("title")}</h1>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button className="shrink-0">
              <Plus className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">{t("addButton")}</span>
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("addDialogTitle")}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-4 py-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="plate">{t("plateLabel")}</Label>
                <Input
                  id="plate"
                  placeholder="ABC-1234"
                  value={plate}
                  onChange={(e) => setPlate(e.target.value.toUpperCase())}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="driver">{t("driverLabel")}</Label>
                <PersonPicker
                  groups={driverGroups(
                    drivers ?? [],
                    { free: tPicker("freeDrivers"), onTrucks: tPicker("driversOnTrucks") },
                    fullName,
                  )}
                  value={
                    selectedDriverId === ""
                      ? undefined
                      : selectedDriverId === "none"
                        ? null
                        : selectedDriverId
                  }
                  onChange={(id) => setSelectedDriverId(id ?? "none")}
                  noneLabel={t("noDriver")}
                  placeholder={t("driverPlaceholder")}
                  className="w-full"
                />
              </div>
              <Button
                onClick={handleCreate}
                disabled={!plate.trim() || createTruck.isPending}
              >
                {createTruck.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                {t("addButton")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <AlertDialog
        open={!!duplicate}
        onOpenChange={(open) => !open && setDuplicate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("duplicateTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {duplicate &&
                t(
                  duplicate.isActive
                    ? "duplicateBody"
                    : "duplicateDeactivatedBody",
                  { plate: duplicate.plate },
                )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {duplicate && !duplicate.isActive ? (
              <>
                <AlertDialogCancel>{tActions("cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    activateTruck.mutate(duplicate.id);
                    setPlate("");
                    setSelectedDriverId("");
                    setDialogOpen(false);
                  }}
                >
                  {t("activate")}
                </AlertDialogAction>
              </>
            ) : (
              <AlertDialogAction>{tActions("ok")}</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Tabs defaultValue="active">
        <div className="flex items-center justify-between gap-4">
          <TabsList>
            <TabsTrigger value="active">
              {t("tabActive")}
              {(trucks?.length ?? 0) > 0 && (
                <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-xs">
                  {trucks?.length}
                </span>
              )}
            </TabsTrigger>
            {isManager && (
              <TabsTrigger value="deactivated">
                {t("tabDeactivated")}
                {(deactivatedTrucks?.length ?? 0) > 0 && (
                  <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-xs">
                    {deactivatedTrucks?.length}
                  </span>
                )}
              </TabsTrigger>
            )}
          </TabsList>

          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
            <Select value={activeManagerFilter} onValueChange={setManagerFilter}>
              <SelectTrigger
                className="w-[200px] shrink-0"
                aria-label={t("filterManagerLabel")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("filterManagerAll")}</SelectItem>
                <SelectItem value="none">{t("filterManagerNone")}</SelectItem>
                {managerOptions.map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <PageSearch
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={t("searchPlaceholder")}
            />
          </div>
        </div>

        <TabsContent value="active" className="mt-4">
          {canTakeTruck && selected.size > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
              <span className="text-sm font-medium">
                {t("selectedCount", { count: selected.size })}
              </span>
              <Button
                size="sm"
                onClick={takeSelected}
                disabled={bulkBusy}
              >
                {bulkBusy ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <UserPlus className="mr-2 h-4 w-4" />
                )}
                {t("takeSelected")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  copyText(selectedTrucks.map(truckLine).join("\n"))
                }
              >
                <Copy className="mr-2 h-4 w-4" />
                {t("copySelected")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSelected(new Set())}
              >
                <X className="mr-2 h-4 w-4" />
                {t("clearSelection")}
              </Button>
            </div>
          )}
          <div className="rounded-lg border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {canTakeTruck && (
                    <TableHead className="w-[36px]">
                      <Checkbox
                        checked={allSelected}
                        onCheckedChange={toggleAll}
                        aria-label={t("selectAll")}
                      />
                    </TableHead>
                  )}
                  <SortableHead column="plate" sort={truckSort} onSort={sortTrucks} className="w-[130px]">
                    {t("colPlate")}
                  </SortableHead>
                  <SortableHead column="status" sort={truckSort} onSort={sortTrucks} className="hidden md:table-cell w-[130px]">
                    {t("colStatus")}
                  </SortableHead>
                  <SortableHead column="driver" sort={truckSort} onSort={sortTrucks}>
                    {t("colDriver")}
                  </SortableHead>
                  <SortableHead column="manager" sort={truckSort} onSort={sortTrucks}>
                    {t("colManager")}
                  </SortableHead>
                  <TableHead className="hidden md:table-cell w-[200px]">
                    {t("colLastNote")}
                  </TableHead>
                  <TableHead className="w-[80px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={`sk-${i}`}>
                      <TableCell>
                        <Skeleton className="h-4 w-16" />
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <Skeleton className="h-6 w-24 rounded-md" />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Skeleton className="h-7 w-7 rounded-full" />
                          <Skeleton className="h-4 w-24" />
                        </div>
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-4 w-24" />
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <Skeleton className="h-4 w-40" />
                      </TableCell>
                      <TableCell>
                        <Skeleton className="h-6 w-6" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : sortedTrucks.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="text-center py-10 text-muted-foreground"
                    >
                      {t("emptyActive")}
                    </TableCell>
                  </TableRow>
                ) : (
                  sortedTrucks.map((truck) => (
                    <TableRow
                      key={truck.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/trucks/${truck.id}`)}
                      data-state={selected.has(truck.id) ? "selected" : undefined}
                    >
                      {canTakeTruck && (
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={selected.has(truck.id)}
                            onCheckedChange={() => toggleOne(truck.id)}
                          />
                        </TableCell>
                      )}
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Link
                          href={`/trucks/${truck.id}?tab=info`}
                          className="inline-flex rounded-[4px] hover:opacity-80"
                        >
                          <LicensePlate plate={truck.plate} />
                        </Link>
                      </TableCell>
                      <TableCell
                        className="hidden md:table-cell"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Select
                          value={truck.status}
                          onValueChange={(v) =>
                            updateTruck.mutate({
                              id: truck.id,
                              data: { status: v as TruckStatus },
                            })
                          }
                        >
                          <SelectTrigger className="h-7 w-[110px] text-xs border-0 px-2 shadow-none focus:ring-0">
                            <Badge
                              variant="outline"
                              className={statusColors[truck.status]}
                            >
                              {tStatus(truck.status)}
                            </Badge>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="AVAILABLE">
                              {tStatus("AVAILABLE")}
                            </SelectItem>
                            <SelectItem value="ON_TRIP">
                              {tStatus("ON_TRIP")}
                            </SelectItem>
                            <SelectItem value="REPAIR">
                              {tStatus("REPAIR")}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      {/* driver name → driver profile */}
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        {truck.currentDriver ? (
                          <Link
                            href={`/drivers/${truck.currentDriver.id}`}
                            className="hover:underline block truncate max-w-[84px] sm:max-w-[200px]"
                          >
                            {fullName(truck.currentDriver)}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      {/* manager name → manager profile */}
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        {truck.manager ? (
                          <Link
                            href={`/managers/${truck.manager.id}`}
                            className="hover:underline block truncate max-w-[84px] sm:max-w-[200px]"
                          >
                            {fullName(truck.manager)}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground/40">—</span>
                        )}
                      </TableCell>
                      {/* last note — hidden on mobile */}
                      <TableCell className="hidden md:table-cell max-w-[200px]">
                        {truck.truckNotes[0] ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="text-xs text-destructive truncate block cursor-help">
                                {truck.truckNotes[0].content}
                              </span>
                            </TooltipTrigger>
                            <TooltipContent
                              side="bottom"
                              align="start"
                              className="max-w-[260px] whitespace-normal break-words"
                            >
                              {truck.truckNotes[0].content}
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          <span className="text-xs text-muted-foreground/40">
                            —
                          </span>
                        )}
                      </TableCell>
                      {/* take/release truck — teamlead / manager / admin */}
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title={t("copyPlateDriver")}
                            onClick={() => copyText(truckLine(truck))}
                          >
                            <Copy className="h-4 w-4 text-muted-foreground" />
                          </Button>
                          {canTakeTruck && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title={
                                truck.managerId === user?.id
                                  ? t("releaseTruck")
                                  : t("takeTruck")
                              }
                              onClick={() =>
                                updateTruck.mutate({
                                  id: truck.id,
                                  data: {
                                    managerId:
                                      truck.managerId === user?.id
                                        ? null
                                        : user?.id,
                                  },
                                })
                              }
                              disabled={updateTruck.isPending}
                            >
                              {truck.managerId === user?.id ? (
                                <UserMinus className="h-4 w-4 text-primary" />
                              ) : (
                                <UserPlus className="h-4 w-4 text-muted-foreground" />
                              )}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {isManager && (
          <TabsContent value="deactivated" className="mt-4">
            <div className="rounded-lg border opacity-75 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("colPlate")}</TableHead>
                    <TableHead>{t("colDriver")}</TableHead>
                    <TableHead>{t("colActions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!deactivatedTrucks || deactivatedTrucks.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3}
                        className="text-center py-10 text-muted-foreground"
                      >
                        {t("emptyDeactivated")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    deactivatedTrucks.map((truck) => (
                      <TableRow key={truck.id}>
                        <TableCell className="font-medium text-muted-foreground">
                          {truck.plate}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {fullName(truck.currentDriver) || "—"}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => activateTruck.mutate(truck.id)}
                            disabled={activateTruck.isPending}
                          >
                            <Eye className="mr-2 h-3.5 w-3.5" />
                            {t("activate")}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
