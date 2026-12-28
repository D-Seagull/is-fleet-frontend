"use client";

import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { addMinutes, format } from "date-fns";
import { ChevronDown, ChevronUp, Clock, Loader2, MapPin, Ruler, Truck, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { AddressSearch } from "@/components/planner/address-search";
import { RouteMark } from "@/components/planner/calendar-parts";
import { NEW_VIA, ParkingMapBody, RouteStatus } from "@/components/planner/parking-map-body";
import { ACTIVE_STATUSES } from "@/components/truck-detail-panel/constants";
import { TruckPositionBar } from "@/components/planner/truck-position-bar";
import { mapNoteKeys, useMapNotes } from "@/hooks/use-map-notes";
import { useTripRoute, type RouteRow, type TripRoute } from "@/hooks/use-trip-route";
import { useTripsByTruck, type TripStop } from "@/hooks/use-trips";
import { dateFnsLocale } from "@/lib/date-fns-locale";
import { fullName } from "@/lib/format";
import { planDrive } from "@/lib/driving-time";
import { toLocalInput, type ParkingDraft } from "@/lib/day-plan";
import type { BoardTruck } from "@/lib/planner";
import { HERE, VEHICLE_LIMITS, addParking, formatCoords, removeParkingAt, type Vehicle } from "@/lib/road-places";

const TRUCK_KEY = "planner.map.truck";
const TRIP_KEY = "planner.map.trip";
/** A route of its own, without a truck. */
const NO_TRUCK = "";

const selectClass = "h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm";

/** "Карта" of the planner: a truck's trip on the whole screen, or any route. */
export function MapView({
  trucks,
  canPlan,
  onPlan,
}: {
  trucks: BoardTruck[];
  canPlan: (truck: BoardTruck) => boolean;
  /** Open the truck's day plan with these parkings in it. */
  onPlan: (truck: BoardTruck, parkings: ParkingDraft[]) => void;
}) {
  const t = useTranslations("planner.map");
  const [picked, setPicked] = useState<string | null>(() => localStorage.getItem(TRUCK_KEY));
  const truck =
    picked === NO_TRUCK ? null : (trucks.find((x) => x.id === picked) ?? trucks.find((x) => x.trip) ?? trucks[0] ?? null);
  const { data: trips = [], isLoading } = useTripsByTruck(truck?.id ?? "");
  // The trip on the way first, then those waiting, oldest first.
  const open = trips
    .filter((x) => ACTIVE_STATUSES.includes(x.status) && !x.deletedAt)
    .sort(
      (a, b) =>
        Number(b.id === truck?.trip?.id) - Number(a.id === truck?.trip?.id) || a.createdAt.localeCompare(b.createdAt),
    );
  const [tripId, setTripId] = useState<string | null>(() => localStorage.getItem(TRIP_KEY));
  const current = open.find((x) => x.id === tripId) ?? open[0];
  const stops = useMemo(() => [...(current?.stops ?? [])].sort((a, b) => a.order - b.order), [current]);
  const tripsLoading = !!truck && isLoading;
  const notes = useMapNotes({ ...mapNoteKeys(truck?.id ?? null, stops), enabled: !tripsLoading });

  const truckPicker = (
    <div className="flex flex-col gap-1.5">
      <select
        aria-label={t("truck")}
        className={selectClass}
        value={truck?.id ?? NO_TRUCK}
        onChange={(e) => {
          setPicked(e.target.value);
          localStorage.setItem(TRUCK_KEY, e.target.value);
        }}
      >
        <option value={NO_TRUCK}>{t("noTruck")}</option>
        {trucks.map((x) => (
          <option key={x.id} value={x.id}>
            {[x.plate, x.driver && fullName(x.driver)].filter(Boolean).join(" · ")}
          </option>
        ))}
      </select>
      {truck &&
        (open.length > 1 ? (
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
        ))}
    </div>
  );

  if (tripsLoading || notes.loading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  return (
    <RouteScreen
      // Its own route per truck and trip.
      key={`${truck?.id ?? "free"}:${current?.id ?? ""}`}
      truckId={truck?.id ?? null}
      loaded={current?.id === truck?.trip?.id && !!truck?.trip?.loaded}
      stops={stops}
      truckPicker={truckPicker}
      onPlan={truck && canPlan(truck) ? (parkings) => onPlan(truck, parkings) : undefined}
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

type Leg = { km: number; minutes: number; /** Driving from the start. */ sum: number };

/**
 * The route's points, moved by dragging or with the arrows. Apart from the
 * screen, so that dragging doesn't redraw the map and the list of parkings.
 */
function RoutePoints({
  trip,
  stops,
  legs,
  arrival,
  onPointAtMap,
}: {
  trip: TripRoute;
  stops: TripStop[];
  /** The road to each row; null = the first one, or not on the map. */
  legs: (Leg | null)[];
  /** Clock time after this much driving. */
  arrival: (minutes: number) => string;
  onPointAtMap: (id: string) => void;
}) {
  const t = useTranslations("planner.map");
  const tMap = useTranslations("planner.parkingMap");
  /** The stop whose address is being looked up. */
  const [findingId, setFindingId] = useState<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const { rows } = trip;
  const first = trip.position ? 1 : 0;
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
                {tMap("km", { km: leg.km })} · {t("duration", hoursMinutes(leg.minutes))}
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
                {leg && (
                  <p className="text-xs text-muted-foreground">
                    {t("around", { time: arrival(leg.sum) })}
                  </p>
                )}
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
  truckPicker,
  onPlan,
}: {
  truckId: string | null;
  loaded: boolean;
  stops: TripStop[];
  truckPicker: React.ReactNode;
  onPlan?: (parkings: ParkingDraft[]) => void;
}) {
  const t = useTranslations("planner.map");
  const tMap = useTranslations("planner.parkingMap");
  const locale = dateFnsLocale(useLocale());
  const id = useId();
  const trip = useTripRoute({ truckId, loaded, stops });
  /** Parkings ticked for the day plan, not sent there yet. */
  const [picked, setPicked] = useState<ParkingDraft[]>([]);
  const [placing, setPlacing] = useState<string | null>(null);
  const [startText, setStartText] = useState(() => toLocalInput(new Date().toISOString()));
  const [driven, setDriven] = useState(0);

  const start = startText ? new Date(startText) : new Date();
  const duration = (min: number) => t("duration", hoursMinutes(min));
  const clock = (min: number) => format(addMinutes(start, min), "EEEEEE dd.MM, HH:mm", { locale });
  const { route, vehicle, rows } = trip;
  const total = route && planDrive(route.minutes, driven * 60);

  // Leg and arrival of each row that is on the map.
  const legs = useMemo(() => {
    let i = -1;
    let sum = 0;
    return rows.map((r) => {
      if (!(r.stop ?? r.via)!.at) return null;
      const leg = i >= 0 ? route?.legs[i] : undefined;
      i++;
      sum += leg?.minutes ?? 0;
      return leg ? { ...leg, sum } : null;
    });
  }, [rows, route]);

  const setVehicle = (patch: Partial<Vehicle>) => trip.setVehicle({ ...vehicle, ...patch });

  const panel = (
    <>
      <div className="flex flex-col gap-3 p-4">
        {truckPicker}
            <RoutePoints
              trip={trip}
              stops={stops}
              legs={legs}
              arrival={(min) => clock(planDrive(min, driven * 60).total)}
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
        {route && total && !trip.routing ? (
          <div
            // Numbers of a new route come in softly.
            key={`${route.km}:${total.total}`}
            className="animate-in fade-in slide-in-from-bottom-1 border-t pt-3 duration-300 motion-reduce:animate-none"
            role="status"
          >
            <p className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold tabular-nums">{duration(total.total)}</span>
              <span className="text-sm text-muted-foreground tabular-nums">{tMap("km", { km: route.km })}</span>
            </p>
            <p className="text-sm">
              {t("arrival")} {clock(total.total)}
            </p>
            {total.breaks + total.rests > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("driving")} {duration(route.minutes)} · {t("breaksList", { breaks: total.breaks, rests: total.rests })}
              </p>
            )}
            <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {tMap("pullHint")}
              {trip.changed && (
                <button type="button" className="text-primary hover:underline" onClick={trip.reset}>
                  {tMap("resetRoute")}
                </button>
              )}
            </p>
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
      <More icon={Clock} title={t("time")}>
            <label htmlFor={`${id}-start`} className="text-xs text-muted-foreground">
              {t("start")}
            </label>
            <Input
              id={`${id}-start`}
              type="datetime-local"
              className="h-8"
              value={startText}
              onChange={(e) => setStartText(e.target.value)}
            />
            <label htmlFor={`${id}-driven`} className="text-xs text-muted-foreground">
              {t("driven")}
            </label>
            <select
              id={`${id}-driven`}
              className={selectClass}
              value={driven}
              onChange={(e) => setDriven(Number(e.target.value))}
            >
              {Array.from({ length: 10 }, (_, h) => (
                <option key={h} value={h}>
                  {t("hours", { h })}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">{t("timeNote")}</p>
      </More>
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
    />
  );
}
