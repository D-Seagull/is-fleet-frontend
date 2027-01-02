"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronUp, Loader2, MapPin, Ruler, Truck, X, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { AddressSearch } from "@/components/planner/address-search";
import { RouteMark } from "@/components/planner/calendar-parts";
import { MapTruckMenu } from "@/components/planner/map-truck-menu";
import { NEW_VIA, ParkingMapBody, RouteLimits, RouteStatus } from "@/components/planner/parking-map-body";
import { TruckPositionBar } from "@/components/planner/truck-position-bar";
import { mapNoteKeys, useMapNotes } from "@/hooks/use-map-notes";
import { usePreviousStop, useTripRoute, type RouteRow, type TripRoute } from "@/hooks/use-trip-route";
import { useSavedParkings } from "@/hooks/use-planner";
import { useMapSource } from "@/hooks/use-road-places";
import { useTripsByTruck, type TripStop } from "@/hooks/use-trips";
import { loadLook } from "@/lib/map-look";
import { fullName } from "@/lib/format";
import { openTrips } from "@/lib/empty-leg";
import type { ParkingDraft } from "@/lib/day-plan";
import type { BoardTruck } from "@/lib/planner";
import { HERE, VEHICLE_LIMITS, addParking, formatCoords, removeParkingAt, type Vehicle } from "@/lib/road-places";

const TRUCK_KEY = "planner.map.truck";
const TRIP_KEY = "planner.map.trip";
/** A route of its own, without a truck. */
const NO_TRUCK = "";

const loadIdle = () => import("@/components/planner/idle-map");
const IdleMap = dynamic(loadIdle, { ssr: false });
/** The heavy part of the tab, fetched while the pointer is on its way there. */
export const preloadMap = () => {
  void loadIdle().catch(() => undefined);
  void import("@/components/planner/parking-map").catch(() => undefined);
};

/** The map without a route yet. Asks for what the map needs anyway. */
export function MapWaiting() {
  const [look] = useState(loadLook);
  const { ticket } = useMapSource();
  useSavedParkings();
  // Most likely the same truck as last time.
  useTripsByTruck(localStorage.getItem(TRUCK_KEY) ?? "");
  useEffect(preloadMap, []);
  return (
    <div className="relative min-h-0 flex-1 bg-muted">
      <div className="absolute inset-0">
        <IdleMap look={look} ticket={ticket} />
      </div>
      <div role="status" className="absolute top-3 left-3 rounded-xl border bg-background p-3 shadow-lg">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    </div>
  );
}

const selectClass = "h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm";

/** "Карта" of the planner: a truck's trip on the whole screen, or any route. */
export function MapView({
  loading,
  trucks,
  canPlan,
  onPlan,
  ...menu
}: {
  /** The trucks are on their way. */
  loading: boolean;
  trucks: BoardTruck[];
  canPlan: (truck: BoardTruck) => boolean;
  /** Open the truck's day plan with these parkings in it. */
  onPlan: (truck: BoardTruck, parkings: ParkingDraft[]) => void;
} & Pick<React.ComponentProps<typeof MapTruckMenu>, "scopes" | "scope" | "onScope" | "meId">) {
  const [picked, setPicked] = useState<string | null>(() => localStorage.getItem(TRUCK_KEY));
  const truck =
    picked === NO_TRUCK ? null : (trucks.find((x) => x.id === picked) ?? trucks.find((x) => x.trip) ?? trucks[0] ?? null);
  // Here, not in the route's screen: another truck keeps the whole window.
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    // An open menu or dialog takes its own Escape first.
    const back = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setExpanded(false);
    };
    window.addEventListener("keydown", back);
    return () => window.removeEventListener("keydown", back);
  }, [expanded]);

  return (
    <div
      className={cn(
        "@container flex min-h-0 flex-col overflow-hidden",
        // Under the menus and dialogs, over everything else.
        expanded ? "fixed inset-0 z-40" : "relative flex-1",
      )}
    >
      <MapTruckMenu
        {...menu}
        trucks={trucks}
        truck={truck}
        onPick={(id) => {
          setPicked(id ?? NO_TRUCK);
          localStorage.setItem(TRUCK_KEY, id ?? NO_TRUCK);
        }}
      />
      {loading ? (
        <MapWaiting />
      ) : (
        <TruckRoute
          truck={truck}
          expanded={expanded}
          onExpand={setExpanded}
          onPlan={truck && canPlan(truck) ? (parkings) => onPlan(truck, parkings) : undefined}
        />
      )}
    </div>
  );
}

/** What the map of one truck needs, asked for before it is drawn. */
function TruckRoute({
  truck,
  ...screen
}: { truck: BoardTruck | null } & Pick<React.ComponentProps<typeof RouteScreen>, "expanded" | "onExpand" | "onPlan">) {
  const t = useTranslations("planner.map");
  const { data: trips = [], isLoading } = useTripsByTruck(truck?.id ?? "");
  // The trip on the way first, then those waiting, oldest first.
  const open = openTrips(trips, truck?.trip?.id);
  const [tripId, setTripId] = useState<string | null>(() => localStorage.getItem(TRIP_KEY));
  const current = open.find((x) => x.id === tripId) ?? open[0];
  const stops = useMemo(() => [...(current?.stops ?? [])].sort((a, b) => a.order - b.order), [current]);
  const tripsLoading = !!truck && isLoading;
  const notes = useMapNotes({ ...mapNoteKeys(truck?.id ?? null, stops), enabled: !tripsLoading });

  const heading = truck && (
    <div className="flex flex-col gap-1.5">
      <div>
        <p className="truncate font-medium">{truck.plate}</p>
        {truck.driver && <p className="truncate text-sm text-muted-foreground">{fullName(truck.driver)}</p>}
      </div>
      {open.length > 1 ? (
        <select
          className={selectClass}
          aria-label={t("trip")}
          value={current.id}
          onChange={(e) => {
            setTripId(e.target.value);
            localStorage.setItem(TRIP_KEY, e.target.value);
          }}
        >
          {open.map((x) => (
            <option key={x.id} value={x.id}>
              {[x.title, x.orderNumber].filter(Boolean).join(" · ")}
            </option>
          ))}
        </select>
      ) : (
        <p className="truncate text-xs text-muted-foreground">{current ? current.title : t("noTrip")}</p>
      )}
    </div>
  );

  const { previous, loading: previousLoading } = usePreviousStop(truck?.id ?? null, current?.id, truck?.trip?.id);

  if (tripsLoading || notes.loading || previousLoading) return <MapWaiting />;
  return (
    <RouteScreen
      // Its own route per truck and trip.
      key={`${truck?.id ?? "free"}:${current?.id ?? ""}`}
      truckId={truck?.id ?? null}
      loaded={current?.id === truck?.trip?.id && !!truck?.trip?.loaded}
      stops={stops}
      previous={previous}
      heading={heading}
      {...screen}
    />
  );
}

/** A number that counts only when it is finished and within the limits. */
function SizeField({
  label,
  value,
  limits,
  onChange,
}: {
  label: string;
  value: number;
  limits: readonly [number, number];
  onChange: (n: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const commit = () => {
    const n = Number(text.replace(",", "."));
    if (!text.trim() || !Number.isFinite(n)) return setText(String(value));
    const ok = Math.min(limits[1], Math.max(limits[0], n));
    setText(String(ok));
    if (ok !== value) onChange(ok);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        inputMode="decimal"
        className="h-8"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
    </div>
  );
}

const hoursMinutes = (min: number) => ({ h: Math.floor(min / 60), min: Math.round(min % 60) });

const labelOf = (r: RouteRow) =>
  r.stop ? r.stop.label : r.via!.label || formatCoords({ lat: r.via!.at[0], lng: r.via!.at[1] });

/**
 * Rows glide to their new places instead of jumping. Offsets, not screen
 * positions: scrolling the card is no reason to move.
 */
function useGlide(list: React.RefObject<HTMLElement | null>) {
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, number>();
    list.current?.querySelectorAll<HTMLElement>("[data-row]").forEach((el) => {
      const id = el.dataset.row!;
      const was = tops.current.get(id);
      next.set(id, el.offsetTop);
      if (was === undefined || was === el.offsetTop || still) return;
      el.animate([{ transform: `translateY(${was - el.offsetTop}px)` }, { transform: "none" }], {
        duration: 260,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
      });
    });
    tops.current = next;
  });
}

/** A line that opens: what is needed now and then. */
function More({
  icon: Icon,
  title,
  defaultOpen,
  children,
}: {
  icon: LucideIcon;
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="border-t">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-accent">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down motion-reduce:animate-none">
        <div className="flex flex-col gap-3 px-4 pt-1 pb-4">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

const iconButton = "rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground";

type Leg = { km: number };

/**
 * The route's points, moved by dragging or with the arrows. Apart from the
 * screen, so that dragging doesn't redraw the map and the list of parkings.
 */
function RoutePoints({
  trip,
  stops,
  legs,
  onPointAtMap,
}: {
  trip: TripRoute;
  stops: TripStop[];
  /** The road to each row; null = the first one, or not on the map. */
  legs: (Leg | null)[];
  onPointAtMap: (id: string) => void;
}) {
  const t = useTranslations("planner.map");
  const tMap = useTranslations("planner.parkingMap");
  /** The stop whose address is being looked up. */
  const [findingId, setFindingId] = useState<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const { rows, fixed: first } = trip;
  const list = useRef<HTMLOListElement>(null);
  useGlide(list);

  return (
    <ol ref={list} aria-label={t("points")} className="relative flex flex-col">
      {rows.map((r, i) => {
        const { id: rowId, at } = (r.stop ?? r.via)!;
        const leg = legs[i];
        const fixed = i < first;
        // The row and the gap above it.
        const accept = (e: React.DragEvent) => {
          if (dragged === null || fixed) return;
          e.preventDefault();
          setOver(i);
        };
        const dropHere = {
          onDragEnter: accept,
          onDragOver: accept,
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            if (dragged !== null) trip.moveRow(dragged, i);
          },
        };
        return (
          <Fragment key={rowId}>
            {leg && (
              <li className="ml-3 border-l pl-5 text-xs text-muted-foreground" {...dropHere}>
                {tMap("km", { km: leg.km })}
              </li>
            )}
            <li
              data-row={rowId}
              draggable={!fixed}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                // Firefox starts no drag without data.
                e.dataTransfer.setData("text/plain", rowId);
                setDragged(i);
              }}
              {...dropHere}
              onDragEnd={() => {
                setDragged(null);
                setOver(null);
              }}
              className={cn(
                "group flex items-start gap-2 rounded-md py-1.5",
                !fixed && "cursor-grab",
                dragged === i && "opacity-50",
                dragged !== null && over === i && dragged !== i && "bg-accent",
              )}
            >
              {r.stop ? (
                <RouteMark mark={r.stop.mark} />
              ) : (
                <span aria-hidden="true" className="size-6 shrink-0 rounded-full border-4 border-blue-700 bg-white" />
              )}
              <div className="min-w-0 flex-1 text-sm">
                <p className="break-words">{labelOf(r)}</p>
                {rowId === trip.previousId && <p className="text-xs text-muted-foreground">{t("previousTrip")}</p>}
                {!at && (
                  <p className="flex flex-wrap gap-x-3 text-xs">
                    <span className="text-amber-700 dark:text-amber-400">{t("noPlace")}</span>
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      onClick={() => setFindingId(findingId === rowId ? null : rowId)}
                    >
                      {t("findAddress")}
                    </button>
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      onClick={() => onPointAtMap(rowId)}
                    >
                      {tMap("showOnMap")}
                    </button>
                  </p>
                )}
              </div>
              {!fixed && (
                <span className="flex shrink-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-fine:opacity-0">
                  {i > first && (
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={`${t("up")}: ${labelOf(r)}`}
                      onClick={() => trip.moveRow(i, i - 1)}
                    >
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  {i < rows.length - 1 && (
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={`${t("down")}: ${labelOf(r)}`}
                      onClick={() => trip.moveRow(i, i + 1)}
                    >
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  {r.via && (
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={`${t("remove")}: ${labelOf(r)}`}
                      onClick={() => trip.removeVia(rowId)}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </span>
              )}
            </li>
            {!at && findingId === rowId && (
              <li className="pb-2 pl-8">
                <AddressSearch
                  label={t("findAddress")}
                  initial={stops.find((s) => s.id === rowId)?.address ?? ""}
                  onPick={(p) => {
                    trip.place(rowId, p.at);
                    setFindingId(null);
                  }}
                />
              </li>
            )}
          </Fragment>
        );
      })}
    </ol>
  );
}

function RouteScreen({
  truckId,
  loaded,
  stops,
  previous,
  heading,
  onPlan,
  expanded,
  onExpand,
}: {
  truckId: string | null;
  loaded: boolean;
  stops: TripStop[];
  previous: TripStop | null;
  heading: React.ReactNode;
  onPlan?: (parkings: ParkingDraft[]) => void;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
}) {
  const t = useTranslations("planner.map");
  const tMap = useTranslations("planner.parkingMap");
  const trip = useTripRoute({ truckId, loaded, stops, previous });
  /** Parkings ticked for the day plan, not sent there yet. */
  const [picked, setPicked] = useState<ParkingDraft[]>([]);
  const [placing, setPlacing] = useState<string | null>(null);

  /** The truck at the wheel, without breaks; on a long way minutes say nothing. */
  const driving = (min: number) =>
    min < 600 ? t("duration", hoursMinutes(min)) : t("hours", { h: Math.round(min / 60) });
  const { route, vehicle, rows } = trip;

  // The road to each row that is on the map.
  const legs = useMemo(() => {
    let i = -1;
    return rows.map((r) => {
      if (!(r.stop ?? r.via)!.at) return null;
      const leg = i >= 0 ? route?.legs[i] : undefined;
      i++;
      return leg ?? null;
    });
  }, [rows, route]);

  const setVehicle = (patch: Partial<Vehicle>) => trip.setVehicle({ ...vehicle, ...patch });

  const panel = (
    <>
      <div className="flex flex-col gap-3 p-4">
        {heading}
            <RoutePoints
              trip={trip}
              stops={previous ? [previous, ...stops] : stops}
              legs={legs}
              onPointAtMap={setPlacing}
            />
        <div className="flex items-end gap-1.5">
          <div className="min-w-0 flex-1">
            <AddressSearch
              label={tMap("addVia")}
              // A trip's own order is known: the point goes where it fits. A
              // route without a trip is entered from the start to the end.
              onPick={(p) => (stops.length ? trip.addVia(p.at, p.at, p.label) : trip.appendVia(p.at, p.label))}
            />
          </div>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="size-8 shrink-0 self-start mt-5.5"
            aria-label={tMap("showOnMap")}
            title={tMap("showOnMap")}
            onClick={() => setPlacing(NEW_VIA)}
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        {!rows.length && <p className="text-xs text-muted-foreground">{t("empty")}</p>}
        {route && !trip.routing ? (
          <div
            // Numbers of a new route come in softly.
            key={route.km}
            className="animate-in fade-in slide-in-from-bottom-1 border-t pt-3 duration-300 motion-reduce:animate-none"
          >
            <p className="flex items-baseline justify-between gap-2" role="status">
              <span className="text-2xl font-semibold tabular-nums">{tMap("km", { km: route.km })}</span>
              <span className="text-xs text-muted-foreground tabular-nums" title={t("driving")}>
                ≈ {driving(route.minutes)}
              </span>
            </p>
            {trip.empty && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <span aria-hidden="true" className="h-1 w-4 rounded-full bg-orange-600" />
                {t("emptyKm", { empty: trip.empty.km, loaded: Math.max(0, route.km - trip.empty.km) })}
              </p>
            )}
            <RouteLimits limits={route.limits} />
            {trip.changed && (
              <button type="button" className="mt-1 text-xs text-primary hover:underline" onClick={trip.reset}>
                {tMap("resetRoute")}
              </button>
            )}
          </div>
        ) : (
          <RouteStatus trip={trip} />
        )}
      </div>

      {truckId && (
        <More icon={Truck} title={tMap("truckNow")} defaultOpen={!!trip.position}>
          <TruckPositionBar
            position={trip.position}
            stops={trip.allStops}
            nextId={trip.nextId}
            onSet={trip.setHere}
            onNext={trip.setNext}
            onPointAtMap={() => setPlacing(HERE)}
          />
        </More>
      )}
      <More icon={Ruler} title={t("vehicle")}>
            <div className="grid grid-cols-3 gap-2">
              {(["height", "length", "weight"] as const).map((k) => (
                <SizeField
                  // A size set on the phone comes in too.
                  key={`${k}:${vehicle[k]}`}
                  label={t(k)}
                  value={vehicle[k]}
                  limits={VEHICLE_LIMITS[k]}
                  onChange={(n) => setVehicle({ [k]: n })}
                />
              ))}
            </div>
            <label className="flex w-fit items-center gap-2 text-sm">
              <Checkbox
                checked={vehicle.avoidFerries}
                onCheckedChange={(v) => setVehicle({ avoidFerries: v === true })}
              />
              {t("avoidFerries")}
            </label>
      </More>
    </>
  );

  return (
    <ParkingMapBody
      trip={trip}
      truckId={truckId}
      placing={placing}
      onPlacing={setPlacing}
      parkings={picked}
      onAdd={onPlan && ((p) => setPicked((list) => addParking(list, p)))}
      onRemove={(p) => setPicked((list) => removeParkingAt(list, p))}
      onDone={() => {
        onPlan?.(picked.filter((p) => p.coords));
        setPicked([]);
      }}
      onClear={() => setPicked([])}
      panel={panel}
      expanded={expanded}
      onExpand={onExpand}
      truckMenu
    />
  );
}
