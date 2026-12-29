"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { BadgeCheck, BookmarkPlus, Check, ChevronDown, Copy, Eraser, ExternalLink, Layers, List, Loader2, MapPin, Maximize2, MessageSquare, Minimize2, Pencil, Plus, Route, Ruler, Trash2, Truck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useConfirm } from "@/components/confirm-dialog";
import { AddressSearch } from "@/components/planner/address-search";
import { DriverPlace } from "@/components/planner/driver-place";
import { PlaceIcon } from "@/components/planner/place-icon";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import type { TripRoute } from "@/hooks/use-trip-route";
import { useDeleteParking, useSavedParkings } from "@/hooks/use-planner";
import {
  useMapSource,
  useRoadPlaces,
  useSavePlace,
  useTruckRoute,
  useUpdatePlace,
  type FoundPlace,
  type PlaceFacts,
} from "@/hooks/use-road-places";
import { externalLinkClick } from "@/lib/open-external";
import { HAS_GOOGLE, isGoogle, loadLook, MAP_VIEWS, SATELLITE, saveLook, type MapLook, type MapView } from "@/lib/map-look";
import { MAX_PARKINGS, type ParkingDraft } from "@/lib/day-plan";
import {
  CATEGORIES,
  DEFAULT_FILTER,
  HERE,
  filterPlaces,
  formatCoords,
  inPlan,
  parseCoords,
  placesNear,
  toParkingDraft,
  type Category,
  type LatLng,
  type MapPlace,
} from "@/lib/road-places";

const ParkingMap = dynamic(() => import("@/components/planner/parking-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  ),
});

const DISTANCES = [2, 5, 10, 20, 50] as const;
const ROAD_KM = 5;
/** The real road can be well off a straight line. */
const STRAIGHT_KM = 20;
const NO_POINTS: LatLng[] = [];
/** Rows drawn at once; a long route has over a thousand places. */
const PAGE = 100;

/** Booking happens on their sites; we hold none of their data. */
const BOOKING = [
  { name: "TRAVIS", url: "https://www.yourtravis.com/" },
  { name: "SNAP", url: "https://snapacc.com/map/" },
];

/** The next tap says where the new parking is. */
const NEW_PLACE = "new";
/** Points of the ruler; more than enough by hand. */
const RULER_MAX = 10;
/** Same limit as the server's. */
const NOTE_MAX = 500;
/** The next tap adds a point to the route. */
export const NEW_VIA = "via";

function Chip({
  on,
  category,
  onClick,
  children,
}: {
  on: boolean;
  category?: Category;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs whitespace-nowrap transition-colors",
        // The dark theme's accent is see-through: a solid colour under it.
        "bg-background",
        on
          ? "border-primary bg-linear-to-r from-accent to-accent"
          : "text-muted-foreground hover:border-primary hover:text-foreground",
      )}
    >
      {category && <PlaceIcon category={category} className={cn("-ml-1", !on && "opacity-40")} />}
      {children}
    </button>
  );
}

function OutLink({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => externalLinkClick(e, url)}
      className="inline-flex items-center gap-1 text-primary hover:underline"
    >
      {children}
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}

type FactsCategory = Exclude<Category, "unknown">;
const FACTS: Record<FactsCategory, Pick<PlaceFacts, "kind" | "fee">> = {
  free: { kind: "PARKING", fee: false },
  paid: { kind: "PARKING", fee: true },
  industrial: { kind: "INDUSTRIAL", fee: null },
};

/** Free / paid / industrial zone: what the person knows about the place. */
function FactsPicker({
  value,
  disabled,
  onChange,
}: {
  value: Category;
  disabled?: boolean;
  onChange: (c: FactsCategory) => void;
}) {
  const t = useTranslations("planner.parkingMap");
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("type")}>
      {(Object.keys(FACTS) as FactsCategory[]).map((c) => (
        <Chip
          key={c}
          on={value === c}
          category={c}
          onClick={() => !disabled && value !== c && onChange(c)}
        >
          {t(`pickType.${c}`)}
        </Chip>
      ))}
    </div>
  );
}

/** Save a place for the whole company: one found on the map, or a new one. */
function SaveForm({
  initial,
  position,
  onPosition,
  onPointAtMap,
  onDone,
}: {
  initial: { name: string; category: Category; guarded: boolean };
  /** Coordinates or a Google Maps link. */
  position: string;
  /** Only for a new place: a found one stays where it is. */
  onPosition?: (text: string) => void;
  onPointAtMap?: () => void;
  onDone: (savedId: string | null) => void;
}) {
  const t = useTranslations("planner.parkingMap");
  const tPlan = useTranslations("planner.dayPlan");
  const tActions = useTranslations("common.actions");
  const id = useId();
  const [name, setName] = useState(initial.name);
  const [category, setCategory] = useState(initial.category);
  const [note, setNote] = useState("");
  const save = useSavePlace();

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!position.trim() || save.isPending) return;
        const facts = category === "unknown" ? { kind: "PARKING" as const, fee: null } : FACTS[category];
        save.mutate(
          { position: position.trim(), name: name.trim() || t("defaultName"), guarded: initial.guarded, note, ...facts },
          {
            onSuccess: ({ created, parking }) => {
              if (created) toast.success(tPlan("parkingSaved"));
              else toast.info(t("alreadySaved", { name: parking.name }));
              onDone(parking.id);
            },
            onError: () => toast.error(onPosition ? t("saveFailed") : t("placeFailed")),
          },
        );
      }}
    >
      {onPosition && (
        <>
          <label htmlFor={`${id}-at`} className="text-xs text-muted-foreground">
            {t("position")}
          </label>
          <div className="flex gap-1.5">
            <Input
              id={`${id}-at`}
              value={position}
              maxLength={2000}
              placeholder="48.74, 7.36"
              onChange={(e) => onPosition(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={onPointAtMap}
              aria-label={t("showOnMap")}
              title={t("showOnMap")}
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </>
      )}
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {t("saveName")}
      </label>
      <Input
        id={id}
        value={name}
        maxLength={90}
        placeholder={t("defaultName")}
        onChange={(e) => setName(e.target.value)}
      />
      <FactsPicker value={category} onChange={setCategory} />
      <Textarea
        value={note}
        maxLength={NOTE_MAX}
        rows={2}
        aria-label={t("note")}
        placeholder={t("notePlaceholder")}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!position.trim() || save.isPending}>
          {tActions("save")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => onDone(null)}>
          {tActions("cancel")}
        </Button>
      </div>
    </form>
  );
}

/** The comment about a place, for all companies: the text, and a form to change it. */
function PlaceNote({ note, disabled, onSave }: { note: string; disabled: boolean; onSave: (note: string) => Promise<boolean> }) {
  const t = useTranslations("planner.parkingMap");
  const tActions = useTranslations("common.actions");
  /** null = not being written. */
  const [text, setText] = useState<string | null>(null);
  if (text === null) {
    return note ? (
      <button
        type="button"
        className="group flex w-full items-start gap-2 rounded-md bg-muted px-2.5 py-2 text-left"
        title={t("editNote")}
        onClick={() => setText(note)}
      >
        <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{note}</span>
        <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
        <span className="sr-only">{t("editNote")}</span>
      </button>
    ) : (
      <button
        type="button"
        className="inline-flex w-fit items-center gap-1 text-xs text-primary hover:underline"
        onClick={() => setText("")}
      >
        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
        {t("addNote")}
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (text.trim() === note || (await onSave(text.trim()))) setText(null);
      }}
    >
      <Textarea
        autoFocus
        value={text}
        maxLength={NOTE_MAX}
        rows={3}
        aria-label={t("note")}
        placeholder={t("notePlaceholder")}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={disabled}>
          {tActions("save")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setText(null)}>
          {tActions("cancel")}
        </Button>
      </div>
    </form>
  );
}

export interface ParkingMapBodyProps {
  trip: TripRoute;
  /** Whose driver can be asked where they are; null = a free route. */
  truckId: string | null;
  /** What the next tap on the map sets: NEW_PLACE, NEW_VIA, HERE or a stop's id. */
  placing: string | null;
  onPlacing: (target: string | null) => void;
  /** Parkings already in the plan. */
  parkings: ParkingDraft[];
  /** Missing = this person doesn't plan the truck. */
  onAdd?: (p: ParkingDraft) => void;
  onRemove?: (p: MapPlace) => void;
  /** Finished with choosing: to the plan with them. */
  onDone?: () => void;
  /** Set = `parkings` are only picked so far, not in a plan yet; this drops them. */
  onClear?: () => void;
  /** The card at the top left: whose route it is and where it goes. */
  panel: React.ReactNode;
  /** Start with the list of parkings open. */
  listOpen?: boolean;
  /** Offer the whole window for the map. */
  expandable?: boolean;
}

/** A card over the map. */
const card = "pointer-events-auto rounded-xl border bg-background shadow-lg";
/** A button of the bar over the map. */
const tool =
  "pointer-events-auto flex h-9 shrink-0 items-center justify-center rounded-lg border bg-background transition-colors hover:border-primary";
const toolOn = "border-primary text-primary";
const rise = "animate-in fade-in slide-in-from-bottom-4 duration-300 motion-reduce:animate-none";

/** Weight or height signs this truck breaks on the way. */
export function RouteLimits({ limits }: { limits?: string[] }) {
  const t = useTranslations("planner.parkingMap");
  if (!limits?.length) return null;
  return (
    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t("limits", { list: limits.join(", ") })}</p>
  );
}

/** "Маршрут вантажівки: 303 км, 3 год 50 хв", or why there is none. */
export function RouteStatus({ trip: { route, routing, line } }: { trip: TripRoute }) {
  const t = useTranslations("planner.parkingMap");
  if (line.length < 2) return null;
  return (
    <p role="status" className="flex items-center gap-1.5 text-sm">
      {routing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
      {routing
        ? t("routing")
        : route
          ? t("truckRoute", { km: route.km, h: Math.floor(route.minutes / 60), min: route.minutes % 60 })
          : t("straightLine")}
    </p>
  );
}

/**
 * The map with parkings along a route, everything else in cards over it:
 * filters on top, the chosen place below, the list on the right.
 * Places people saved are "confirmed", for all companies.
 */
export function ParkingMapBody({
  trip,
  truckId,
  placing,
  onPlacing,
  parkings,
  onAdd,
  onRemove,
  onDone,
  onClear,
  panel,
  listOpen = false,
  expandable = false,
}: ParkingMapBodyProps) {
  const t = useTranslations("planner.parkingMap");
  const tPlan = useTranslations("planner.dayPlan");
  const tMapView = useTranslations("planner.map");
  const tActions = useTranslations("common.actions");
  const { mapStops, vias, route, routing, line, addVia } = trip;
  /** null = not chosen: depends on whether the road is known. */
  const [chosenKm, setKm] = useState<number | null>(null);
  const [filter, setFilter] = useState(DEFAULT_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [saving, setSaving] = useState(false);
  /** Position typed or tapped for a new parking; null = no form open. */
  const [adding, setAdding] = useState<string | null>(null);
  const update = useUpdatePlace();
  const save = useSavePlace();
  /**
   * What the person says about a place. One nobody has saved yet becomes a
   * confirmed one by that: the OSM copy is refreshed, not ours to edit.
   */
  const tell = async (p: MapPlace, said: Partial<PlaceFacts>): Promise<boolean> => {
    try {
      if (p.savedId) {
        await update.mutateAsync({ id: p.savedId, ...said });
        return true;
      }
      const { created, parking } = await save.mutateAsync({
        position: formatCoords(p),
        name: p.name || t("defaultName"),
        kind: p.category === "industrial" ? "INDUSTRIAL" : "PARKING",
        fee: p.fee,
        guarded: p.guarded,
        ...said,
      });
      // Someone saved this spot meanwhile: it gets only what was said now.
      if (!created) await update.mutateAsync({ id: parking.id, ...said });
      setSelectedId(`saved:${parking.id}`);
      return true;
    } catch {
      toast.error(t("placeFailed"));
      return false;
    }
  };
  const telling = update.isPending || save.isPending;
  const confirm = useConfirm();
  const del = useDeleteParking();
  /** Out of the list of all companies; a place from the shared copy stays, unconfirmed. */
  const erase = async (p: MapPlace) => {
    if (!p.savedId || del.isPending) return;
    const sure = await confirm({
      title: t("deleteTitle"),
      description: t("deleteText", { name: title(p) }),
      confirmText: tActions("delete"),
      destructive: true,
    });
    if (!sure) return;
    try {
      await del.mutateAsync(p.savedId);
      setSelectedId((id) => (id === p.id ? null : id));
      toast.success(t("deleted"));
    } catch {
      toast.error(t("deleteFailed"));
    }
  };
  /** The ruler: truck road between points tapped on the map; apart from the route. */
  const [measured, setMeasured] = useState<LatLng[] | null>(null);
  const { data: way, isFetching: measuring } = useTruckRoute(measured ?? NO_POINTS, trip.vehicle);
  const ruler = useMemo(() => {
    if (!measured) return null;
    const road = measured.length > 1 ? way : null;
    return { points: measured, line: road?.line ?? measured, road: !!road };
  }, [measured, way]);
  const measureTo = (at: LatLng) => setMeasured((m) => (m && m.length < RULER_MAX ? [...m, at] : (m ?? [at])));
  const list = useRef<HTMLDivElement>(null);
  const [showList, setShowList] = useState(listOpen);

  /** Type for a new parking picked in the map's menu; `key` opens a fresh form. */
  const [newType, setNewType] = useState<{ category: Category; key: number }>({ category: "free", key: 0 });
  const [menu, setMenu] = useState<{ at: LatLng; x: number; y: number } | null>(null);
  const addAt = (at: LatLng, category: Category) => {
    setSelectedId(null);
    setSaving(false);
    setNewType((n) => ({ category, key: n.key + 1 }));
    setAdding(formatCoords({ lat: at[0], lng: at[1] }));
  };
  const copyCoords = async (at: LatLng) => {
    const coords = formatCoords({ lat: at[0], lng: at[1] });
    try {
      await navigator.clipboard.writeText(coords);
      toast.success(t("coordsCopied", { coords }));
    } catch {
      toast.error(t("copyFailed"));
    }
  };
  const [look, keepLook] = useState(loadLook);
  const setLook = (change: Partial<MapLook>) => {
    const next = { ...look, ...change };
    keepLook(next);
    saveLook(next);
  };
  const source = useMapSource();
  const [focus, setFocus] = useState<{ at: LatLng; zoom?: number } | null>(null);
  /** What the address search over the map found. */
  const [foundPlace, setFoundPlace] = useState<FoundPlace | null>(null);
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

  const km = chosenKm ?? (route ? ROAD_KM : STRAIGHT_KM);

  const pins = useMemo(() => {
    const at = parseCoords(adding);
    return [
      ...mapStops,
      ...(at ? [{ id: NEW_PLACE, mark: "new" as const, label: t("newPlace"), at }] : []),
      ...(foundPlace ? [{ id: "found", mark: "new" as const, ...foundPlace }] : []),
    ];
  }, [mapStops, adding, foundPlace, t]);

  const alongRoute = useRoadPlaces(line, km, !routing);
  // The ruler's way gets its parkings too, before the trip's own.
  const rulerLine = ruler && ruler.points.length > 1 ? ruler.line : NO_POINTS;
  const rulerKm = chosenKm ?? (ruler?.road ? ROAD_KM : STRAIGHT_KM);
  const alongRuler = useRoadPlaces(rulerLine, rulerKm, !measuring);
  const isFetching = alongRoute.isFetching || alongRuler.isFetching;
  const isError = alongRoute.isError || (rulerLine.length > 0 && alongRuler.isError);
  const truncated = alongRoute.data?.truncated || (rulerLine.length > 0 && alongRuler.data?.truncated);
  const refetch = () => {
    if (alongRoute.isError) void alongRoute.refetch();
    if (alongRuler.isError) void alongRuler.refetch();
  };
  const { data: saved } = useSavedParkings();
  const nearRoute = useMemo(
    () => placesNear(line, km, alongRoute.data?.places ?? [], saved ?? []),
    [line, km, alongRoute.data, saved],
  );
  // Another line's answer tells distances from that line: wait for the own one.
  const rulerRoad = alongRuler.isPlaceholderData ? undefined : alongRuler.data;
  const nearRuler = useMemo(
    () => placesNear(rulerLine, rulerKm, rulerRoad?.places ?? [], saved ?? []),
    [rulerLine, rulerKm, rulerRoad, saved],
  );
  const { near, byRuler } = useMemo(() => {
    const byRuler = new Set(nearRuler.map((p) => p.id));
    return { near: [...nearRuler, ...nearRoute.filter((p) => !byRuler.has(p.id))], byRuler };
  }, [nearRuler, nearRoute]);
  const counts = useMemo(() => {
    const c = {} as Record<Category, number>;
    for (const p of near) c[p.category] = (c[p.category] ?? 0) + 1;
    return c;
  }, [near]);
  const places = useMemo(() => filterPlaces(near, filter), [near, filter]);
  const selected = places.find((p) => p.id === selectedId) ?? null;
  /** The parking whose sign was right-clicked, if this person may delete it. */
  const menuPlace = menu
    ? places.find((p) => p.canDelete && p.lat === menu.at[0] && p.lng === menu.at[1])
    : undefined;
  const index = selected ? places.indexOf(selected) : -1;
  const shown = places.slice(0, Math.max(limit, index + 1));

  // Picked on the map: show its row.
  useEffect(() => {
    if (!selectedId) return;
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selectedId, showList]);

  const select = (id: string) => {
    setSelectedId(id);
    setSaving(false);
    setAdding(null);
  };
  /** A route without a trip is entered from its start to its end. */
  const addPoint = (at: LatLng, label?: string) =>
    mapStops.length > 1 ? addVia(at, at, label) : trip.appendVia(at, label);
  const moreFilters = [filter.confirmed, filter.shower, filter.toilets, chosenKm !== null].filter(Boolean).length;
  const kindOf = (p: MapPlace) => t(p.restArea ? "restArea" : `single.${p.category}`);
  const title = (p: MapPlace) => p.name || kindOf(p);
  const facts = (p: MapPlace) =>
    [
      byRuler.has(p.id)
        ? t("fromRuler", { km: Math.round(p.atKm) })
        : line.length > 1 ? t(trip.position ? "fromTruck" : "fromStart", { km: Math.round(p.atKm) }) : null,
      t("aside", { km: p.offKm < 1 ? "<1" : Math.round(p.offKm) }),
      p.capacity ? t("capacity", { count: p.capacity }) : null,
      p.guarded ? tPlan("guarded") : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const chosen = parkings.filter((p) => p.name.trim() || p.coords.trim() || p.address.trim()).length;
  const full = chosen >= MAX_PARKINGS;
  const added = selected ? inPlan(selected, parkings) : false;
  const google = selected
    ? `https://www.google.com/maps?q=${encodeURIComponent(formatCoords(selected))}`
    : "";

  return (
    <div
      className={cn(
        "@container min-h-0 overflow-hidden bg-muted",
        // Under the menus and dialogs, over everything else.
        expanded ? "fixed inset-0 z-40" : "relative flex-1",
      )}
    >
      <div
        className={cn(
          "absolute inset-0 [&_.maplibregl-ctrl-bottom-right]:transition-[right] [&_.maplibregl-ctrl-bottom-right]:duration-300",
          // The buttons and the © line step aside for the list.
          showList && "@2xl:[&_.maplibregl-ctrl-bottom-right]:right-77! @5xl:[&_.maplibregl-ctrl-bottom-right]:right-83!",
        )}
      >
            <ParkingMap
              ticket={source.ticket}
              line={line}
              road={!!route}
              empty={trip.empty?.line}
              stops={pins}
              places={places}
              selectedId={selected?.id ?? null}
              placing={!!placing}
              label={t("mapLabel")}
              look={look}
              vias={vias}
              viaTitle={t("viaHint")}
              fitKey={trip.fitKey}
              routing={routing}
              focus={focus}
              listOpen={showList}
              ruler={ruler}
              onRulerAdd={measureTo}
              onRulerMove={(i, at) => setMeasured((m) => m && m.map((p, n) => (n === i ? at : p)))}
              onRulerRemove={(i) => setMeasured((m) => m && m.filter((_, n) => n !== i))}
              onPullRoute={addVia}
              onMoveVia={trip.moveVia}
              onRemoveVia={trip.removeVia}
              onMenu={(at, x, y) => {
                onPlacing(null);
                setMenu({ at, x, y });
              }}
              onSelect={select}
              onPlace={(at) => {
                if (!placing) return;
                if (placing === NEW_VIA) addPoint(at);
                else if (placing === HERE) trip.setHere(at);
                else if (placing === NEW_PLACE) setAdding(formatCoords({ lat: at[0], lng: at[1] }));
                else trip.place(placing, at);
                onPlacing(null);
              }}
            />
            <DropdownMenu open={!!menu} onOpenChange={(open) => !open && setMenu(null)}>
              {/* Nothing to see: the menu opens where the map was clicked. */}
              <DropdownMenuTrigger asChild>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute size-0"
                  style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuLabel>{t("addParking")}</DropdownMenuLabel>
                {(Object.keys(FACTS) as FactsCategory[]).map((c) => (
                  <DropdownMenuItem key={c} onSelect={() => menu && addAt(menu.at, c)}>
                    <PlaceIcon category={c} />
                    {t(`pickType.${c}`)}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => menu && trip.setHere(menu.at)}>
                  <Truck aria-hidden="true" />
                  {t("truckHere")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => menu && addPoint(menu.at)}>
                  <Route aria-hidden="true" />
                  {t("viaHere")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={(measured?.length ?? 0) >= RULER_MAX}
                  onSelect={() => menu && measureTo(menu.at)}
                >
                  <Ruler aria-hidden="true" />
                  {t(measured?.length ? "measureTo" : "measureFrom")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => menu && void copyCoords(menu.at)}>
                  <Copy aria-hidden="true" />
                  {t("copyCoords")}
                </DropdownMenuItem>
                {menuPlace && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => void erase(menuPlace)}>
                      <Trash2 aria-hidden="true" />
                      {t("deletePlace")}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
      </div>

      <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 p-3 pb-9 @2xl:flex-row @2xl:gap-3">
        <div
          className={cn(
            card,
            "max-h-[45%] shrink-0 overflow-y-auto @2xl:max-h-full @2xl:w-72 @2xl:self-start @5xl:w-80",
            // No room for both: the list takes the place of the route.
            showList && "@max-5xl:hidden",
          )}
        >
          {panel}
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col items-start gap-2">
          <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5 *:shadow-md">
            {(source.here || HAS_GOOGLE) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`${t("mapView")}: ${t(`views.${look.view}`)}`}
                    className={cn(tool, "gap-1.5 px-2.5 text-sm")}
                  >
                    <Layers className="h-4 w-4" aria-hidden="true" />
                    <span className="max-w-32 truncate">
                      {t(`views.${look.view}`)}
                      {look.traffic && ` + ${t("trafficShort")}`}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuLabel>{t("mapView")}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={look.view} onValueChange={(v) => setLook({ view: v as MapView })}>
                    {MAP_VIEWS.filter((v) => source.here || isGoogle(v) || v === "osm").map((v) => (
                      <DropdownMenuRadioItem key={v} value={v} onSelect={(e) => e.preventDefault()}>
                        {t(`views.${v}`)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  {(["signs", "traffic"] as const).map((k) => (
                    <DropdownMenuCheckboxItem
                      key={k}
                      checked={look[k]}
                      // The signs are drawn into HERE's own pictures.
                      disabled={k === "signs" && (look.view === "osm" || isGoogle(look.view))}
                      onCheckedChange={(on) => setLook({ [k]: on === true })}
                      onSelect={(e) => e.preventDefault()}
                    >
                      {t(k)}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <div className="pointer-events-auto flex h-9 w-56 items-center rounded-lg border bg-background @5xl:w-80">
              <div className="min-w-0 flex-1">
                <AddressSearch
                  bar
                  label={t("searchMap")}
                  onPick={(p) => {
                    setFoundPlace(p);
                    setFocus({ at: p.at, zoom: 14 });
                  }}
                />
              </div>
              <button
                type="button"
                className="flex size-8 shrink-0 items-center justify-center rounded-md hover:text-primary"
                aria-label={`${t("addVia")}: ${t("showOnMap")}`}
                title={`${t("addVia")}: ${t("showOnMap")}`}
                onClick={() => {
                  setMeasured(null);
                  onPlacing(NEW_VIA);
                }}
              >
                <MapPin className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              className={cn(tool, "w-9", measured && toolOn)}
              aria-pressed={!!measured}
              aria-label={t("ruler")}
              title={t("ruler")}
              onClick={() => {
                onPlacing(null);
                setMeasured(measured ? null : []);
              }}
            >
              <Ruler className="h-4 w-4" aria-hidden="true" />
            </button>
            {truckId && <DriverPlace key={truckId} truckId={truckId} onShow={(at) => setFocus({ at, zoom: 13 })} />}
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(tool, "gap-1.5 px-2 text-sm")}
                  aria-label={t("parkings", { count: places.length })}
                  title={t("parkings", { count: places.length })}
                >
                  {isFetching || routing ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex size-5 items-center justify-center rounded bg-blue-700 text-xs font-bold text-white"
                    >
                      P
                    </span>
                  )}
                  <span className="tabular-nums">{places.length}</span>
                  {moreFilters > 0 && (
                    <span className="flex size-4 items-center justify-center rounded-full bg-primary text-[10px] text-primary-foreground">
                      {moreFilters}
                    </span>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="flex w-72 flex-col gap-3">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("filters")}>
          {CATEGORIES.map((c) => (
            <Chip
              key={c}
              on={filter.categories.includes(c)}
              category={c}
              onClick={() =>
                setFilter((f) => ({
                  ...f,
                  categories: f.categories.includes(c)
                    ? f.categories.filter((x) => x !== c)
                    : [...f.categories, c],
                }))
              }
            >
              {t(`category.${c}`)}
              <span className="text-muted-foreground tabular-nums">{counts[c] ?? 0}</span>
            </Chip>
          ))}
                </div>
                <div className="flex flex-col gap-1.5" role="group" aria-label={t("distance")}>
                  <span className="text-xs text-muted-foreground">{t("distance")}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {DISTANCES.map((d) => (
                      <Chip key={d} on={km === d} onClick={() => setKm(d)}>
                        {t("km", { km: d })}
                      </Chip>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Chip on={filter.confirmed} onClick={() => setFilter((f) => ({ ...f, confirmed: !f.confirmed }))}>
                    <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("confirmed")}
                    <span className="text-muted-foreground tabular-nums">{near.filter((p) => p.confirmed).length}</span>
                  </Chip>
                  <Chip on={filter.shower} onClick={() => setFilter((f) => ({ ...f, shower: !f.shower }))}>
                    {t("shower")}
                  </Chip>
                  <Chip on={filter.toilets} onClick={() => setFilter((f) => ({ ...f, toilets: !f.toilets }))}>
                    {t("toilets")}
                  </Chip>
                </div>
                <div className="flex flex-wrap gap-1.5 border-t pt-3">
                  <Chip on={showList} onClick={() => setShowList(!showList)}>
                    <List className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("list")}
                  </Chip>
                  <Chip
                    on={adding !== null}
                    onClick={() => {
                      setSelectedId(null);
                      setAdding(adding === null ? "" : null);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("newPlace")}
                  </Chip>
                </div>
              </PopoverContent>
            </Popover>
            {expandable && (
              <button
                type="button"
                className={cn(tool, "w-9")}
                aria-label={t(expanded ? "shrink" : "expand")}
                title={t(expanded ? "shrink" : "expand")}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? (
                  <Minimize2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {foundPlace && (
            <div className={cn(card, "flex max-w-full items-center gap-2 py-1 pr-1 pl-3 text-sm", rise)}>
              <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span role="status" className="min-w-0 truncate" title={foundPlace.label}>
                {foundPlace.label}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="shrink-0"
                onClick={() => {
                  addPoint(foundPlace.at, foundPlace.label);
                  setFoundPlace(null);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t("addVia")}
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8 shrink-0"
                aria-label={tActions("close")}
                onClick={() => setFoundPlace(null)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          )}
          {placing && (
            <div
              className={cn(card, "flex max-w-full items-center gap-2 bg-primary py-1 pr-1 pl-3 text-sm text-primary-foreground", rise)}
              role="status"
            >
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                {t("tapMap")} {trip.missing.find((m) => m.id === placing)?.label}
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={() => onPlacing(null)}>
                <X className="h-4 w-4" aria-hidden="true" />
                {t("stopPlacing")}
              </Button>
            </div>
          )}
          {measured && (
            <div className={cn(card, "flex items-center gap-2 py-1 pr-1 pl-3 text-sm", rise)}>
              <Ruler className="h-4 w-4 shrink-0 text-fuchsia-700 dark:text-fuchsia-400" aria-hidden="true" />
              <span role="status" className="min-w-0">
                {measured.length < 2 ? (
                  t(measured.length ? "rulerNext" : "rulerStart")
                ) : measuring ? (
                  t("routing")
                ) : way ? (
                  <>
                    <b className="tabular-nums">{t("km", { km: way.km })}</b>
                    {" · "}
                    <b className="tabular-nums">
                      {tMapView("duration", { h: Math.floor(way.minutes / 60), min: Math.round(way.minutes % 60) })}
                    </b>
                  </>
                ) : (
                  t("rulerFailed")
                )}
              </span>
              {measured.length > 0 && (
                <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={t("rulerErase")} title={t("rulerErase")} onClick={() => setMeasured([])}>
                  <Eraser className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
              <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={tActions("close")} title={tActions("close")} onClick={() => setMeasured(null)}>
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          )}
          {onAdd && onDone && chosen > 0 && (
            <div className={cn(card, "flex flex-wrap items-center gap-2 py-1 pr-1 pl-3 text-sm", rise)}>
              <span role="status">{t(onClear ? "picked" : "inPlanCount", { count: chosen, max: MAX_PARKINGS })}</span>
              <Button type="button" size="sm" onClick={onDone}>
                <Check className="h-4 w-4" aria-hidden="true" />
                {t(onClear ? "addToPlan" : "done")}
              </Button>
              {onClear && (
                <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={t("unpickAll")} title={t("unpickAll")} onClick={onClear}>
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          )}
          {isError && !showList && (
            <div className={cn(card, "flex items-center gap-2 py-1 pr-1 pl-3 text-sm", rise)} role="alert">
              {t("failed")}
              <Button type="button" size="sm" variant="ghost" onClick={refetch}>
                {t("retry")}
              </Button>
            </div>
          )}

          <div className="mt-auto flex min-h-0 w-full items-end gap-2">
            {adding !== null ? (
              <div className={cn(card, "relative max-h-full w-full max-w-sm overflow-y-auto p-4 text-sm", rise)}>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="absolute top-2 right-2 size-7"
                  aria-label={tActions("close")}
                  onClick={() => setAdding(null)}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
                <p className="mb-2 text-base font-medium">{t("newPlace")}</p>
                <SaveForm
                  key={newType.key}
                  initial={{ name: "", category: newType.category, guarded: false }}
                  position={adding}
                  onPosition={setAdding}
                  onPointAtMap={() => onPlacing(NEW_PLACE)}
                  onDone={(savedId) => {
                    setAdding(null);
                    if (savedId) setSelectedId(`saved:${savedId}`);
                  }}
                />
              </div>
            ) : (
              selected && (
              <div
                key={selected.id}
                className={cn(card, "relative flex max-h-full w-full max-w-sm flex-col gap-2 overflow-y-auto p-4 text-sm", rise)}
              >
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="absolute top-2 right-2 size-7"
                  aria-label={tActions("close")}
                  onClick={() => setSelectedId(null)}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
                <div>
                  <p className="pr-6 text-base font-medium break-words">{title(selected)}</p>
                  <p className="text-xs text-muted-foreground">{facts(selected)}</p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      selected.confirmed ? t("confirmedOne") : null,
                      selected.name ? kindOf(selected) : null,
                      selected.restArea && selected.fee !== null
                        ? t(`category.${selected.category}`).toLowerCase()
                        : null,
                      selected.amenities.includes("toilets") ? t("toilets") : null,
                      selected.amenities.includes("shower") ? t("shower") : null,
                      selected.openingHours,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {!selected.confirmed && (selected.restArea || selected.category === "industrial") && (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t("notConfirmed")}</p>
                  )}
                </div>
                {saving ? (
                  <SaveForm
                    key={selected.id}
                    initial={{ name: selected.name, category: selected.category, guarded: selected.guarded }}
                    position={formatCoords(selected)}
                    onDone={(savedId) => {
                      setSaving(false);
                      if (savedId) setSelectedId(`saved:${savedId}`);
                    }}
                  />
                ) : (
                  <>
                    <FactsPicker
                      value={selected.category}
                      disabled={telling}
                      onChange={(c) => void tell(selected, FACTS[c])}
                    />
                    <PlaceNote note={selected.note} disabled={telling} onSave={(note) => tell(selected, { note })} />
                    <div className="flex flex-wrap gap-2">
                    {line.length > 1 && (
                      <Button
                        type="button"
                        size="sm"
                        variant={onAdd ? "outline" : "default"}
                        onClick={() => addVia([selected.lat, selected.lng], [selected.lat, selected.lng], title(selected))}
                      >
                        <Route className="h-4 w-4" aria-hidden="true" />
                        {t("routeHere")}
                      </Button>
                    )}
                    {onAdd && (
                      <Button
                        size="sm"
                        type="button"
                        variant={added ? "outline" : "default"}
                        disabled={!added && full}
                        onClick={() => (added ? onRemove?.(selected) : onAdd(toParkingDraft(selected)))}
                      >
                        {added ? (
                          <X className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        )}
                        {added
                          ? t(onClear ? "unpick" : "removeFromPlan")
                          : full
                            ? t(onClear ? "pickFull" : "planFull", { max: MAX_PARKINGS })
                            : t(onClear ? "pickOne" : "addToPlan")}
                      </Button>
                    )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <button
                        type="button"
                        className="text-primary hover:underline"
                        onClick={() => {
                          // Only for this look; the usual view stays the usual one.
                          keepLook({ ...look, view: SATELLITE });
                          setFocus({ at: [selected.lat, selected.lng] });
                        }}
                      >
                        {t("lookClose")}
                      </button>
                      <OutLink url={google}>Google Maps</OutLink>
                      {!selected.confirmed && (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                          onClick={() => setSaving(true)}
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("savePlace")}
                        </button>
                      )}
                      {selected.canDelete && (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-destructive hover:underline"
                          disabled={del.isPending}
                          onClick={() => void erase(selected)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("deletePlace")}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
              )
            )}
          </div>
        </div>

        {showList && (
          <div
            className={cn(
              card,
              "flex max-h-[45%] min-h-0 flex-col overflow-hidden @2xl:-mb-6 @2xl:max-h-none @2xl:w-72 @5xl:w-80",
              "animate-in fade-in slide-in-from-right-6 duration-300 motion-reduce:animate-none",
            )}
          >
            <div className="flex items-center gap-2 border-b py-1.5 pr-1.5 pl-4 text-sm font-medium" role="status">
              {line.length > 0 || rulerLine.length > 0 ? t("found", { count: places.length }) : t("list")}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="ml-auto size-7"
                aria-label={tActions("close")}
                onClick={() => setShowList(false)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
              {line.length === 0 && rulerLine.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-sm text-muted-foreground">
                  {t("noRoute")}
                  <Button type="button" size="sm" variant="outline" onClick={() => onPlacing(NEW_VIA)}>
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    {t("searchHere")}
                  </Button>
                </div>
              ) : isError ? (
                <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-sm text-muted-foreground">
                  {t("failed")}
                  <Button type="button" size="sm" variant="outline" onClick={refetch}>
                    {t("retry")}
                  </Button>
                </div>
              ) : (
                <>
                  {!isFetching && !routing && places.length === 0 && (
                    <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t("nothing")}</p>
                  )}
                  {shown.map((p) => (
                    <div
                      key={p.id}
                      className={cn("flex border-b hover:bg-accent", p.id === selectedId && "bg-accent")}
                    >
                    {onAdd && (
                      // The whole left edge takes the click, not just the small box.
                      <label className="flex shrink-0 cursor-pointer items-start py-2.5 pr-1 pl-3">
                        <Checkbox
                          checked={inPlan(p, parkings)}
                          disabled={full && !inPlan(p, parkings)}
                          aria-label={`${t(onClear ? "pickOne" : "addToPlan")}: ${title(p)}`}
                          onCheckedChange={(on) => (on ? onAdd(toParkingDraft(p)) : onRemove?.(p))}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      aria-pressed={p.id === selectedId}
                      onClick={() => select(p.id)}
                      className={cn("flex min-w-0 flex-1 items-start gap-2 py-2 pr-4 text-left", onAdd ? "pl-1" : "pl-4")}
                    >
                      <PlaceIcon category={p.category} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm break-words">
                          {title(p)}
                          {p.confirmed && (
                            <BadgeCheck
                              className="ml-1 inline h-3.5 w-3.5 text-primary"
                              aria-label={t("confirmedOne")}
                            />
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground">{facts(p)}</span>
                        {p.note && <span className="block truncate text-xs italic">{p.note}</span>}
                      </span>
                    </button>
                    </div>
                  ))}
                  {shown.length < places.length && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full text-primary"
                      onClick={() => setLimit(shown.length + PAGE)}
                    >
                      {t("more", { count: places.length - shown.length })}
                    </Button>
                  )}
                  {truncated && (
                    <p className="px-4 py-2 text-xs text-muted-foreground">{t("truncated")}</p>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 border-t px-4 py-2 text-xs text-muted-foreground">
              {t("booking")}
              {BOOKING.map((b) => (
                <OutLink key={b.name} url={b.url}>
                  {b.name}
                </OutLink>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
