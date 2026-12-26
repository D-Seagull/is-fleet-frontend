"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { BadgeCheck, BookmarkPlus, Check, ExternalLink, Loader2, MapPin, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { MapStop } from "@/components/planner/parking-map";
import type { TripStop } from "@/hooks/use-trips";
import { useSavedParkings } from "@/hooks/use-planner";
import { useRoadPlaces, useSavePlace, useTruckRoute, useUpdatePlace, type PlaceFacts } from "@/hooks/use-road-places";
import { externalLinkClick } from "@/lib/open-external";
import { stopLabel } from "@/lib/stop-types";
import { MAX_PARKINGS, type ParkingDraft } from "@/lib/day-plan";
import {
  CATEGORIES,
  CATEGORY_COLOR,
  DEFAULT_FILTER,
  filterPlaces,
  formatCoords,
  inPlan,
  insertVia,
  loadVias,
  parseCoords,
  placesNear,
  storeVias,
  toParkingDraft,
  waypointsOf,
  type Category,
  type LatLng,
  type MapPlace,
  type Via,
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
/** Rows drawn at once; a long route has over a thousand places. */
const PAGE = 100;

/** Booking happens on their sites; we hold none of their data. */
const BOOKING = [
  { name: "TRAVIS", url: "https://www.yourtravis.com/" },
  { name: "SNAP", url: "https://snapacc.com/map/" },
];

const STOP_COLOR: Record<string, string> = {
  LOADING: "#059669",
  UNLOADING: "#dc2626",
  PARKING: "#6366f1",
  CROSSING: "#0284c7",
};

/** A search point set by hand when the trip has none. */
const FREE_POINT = "point";
/** The next tap says where the new parking is. */
const NEW_PLACE = "new";
/** The next tap adds a point to the route. */
const NEW_VIA = "via";

function Chip({
  on,
  color,
  onClick,
  children,
}: {
  on: boolean;
  color?: string;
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
        on ? "border-primary bg-accent" : "text-muted-foreground hover:bg-accent",
      )}
    >
      {color && (
        <span
          aria-hidden="true"
          className={cn("size-2.5 rounded-full", !on && "opacity-40")}
          style={{ backgroundColor: color }}
        />
      )}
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
          color={CATEGORY_COLOR[c]}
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
  const [guarded, setGuarded] = useState(initial.guarded);
  const save = useSavePlace();

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!position.trim() || save.isPending) return;
        const facts = category === "unknown" ? { kind: "PARKING" as const, fee: null } : FACTS[category];
        save.mutate(
          { position: position.trim(), name: name.trim() || t("defaultName"), guarded, ...facts },
          {
            onSuccess: ({ created, parking }) => {
              if (created) toast.success(tPlan("parkingSaved"));
              else toast.info(t("alreadySaved", { name: parking.name }));
              onDone(parking.id);
            },
            onError: () => toast.error(onPosition ? t("saveFailed") : tPlan("failed")),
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
      <label className="flex w-fit items-center gap-2 text-sm">
        <Checkbox checked={guarded} onCheckedChange={(v) => setGuarded(v === true)} />
        {tPlan("guarded")}
      </label>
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

export interface ParkingMapDialogProps {
  onOpenChange: (open: boolean) => void;
  /** "DW6RR90 · Познань → Ганновер" */
  subtitle: string;
  /** Stops of the current trip, in order. */
  stops: TripStop[];
  /** Parkings already in the plan's form. */
  parkings: ParkingDraft[];
  onAdd: (p: ParkingDraft) => void;
  onRemove: (p: MapPlace) => void;
}

/**
 * "Вибрати на карті" of the day plan: free and paid truck parkings and
 * industrial zones along the trip. Those the company saved are "confirmed".
 */
export function ParkingMapDialog({
  onOpenChange,
  subtitle,
  stops,
  parkings,
  onAdd,
  onRemove,
}: ParkingMapDialogProps) {
  const t = useTranslations("planner.parkingMap");
  const tPlan = useTranslations("planner.dayPlan");
  const tStop = useTranslations("common.stopType");
  /** null = not chosen: depends on whether the road is known. */
  const [chosenKm, setKm] = useState<number | null>(null);
  const [filter, setFilter] = useState(DEFAULT_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [saving, setSaving] = useState(false);
  /** Positions shown by hand, for this window only (the trip isn't changed). */
  const [placed, setPlaced] = useState<Record<string, LatLng>>({});
  const [placing, setPlacing] = useState<string | null>(null);
  /** Position typed or tapped for a new parking; null = no form open. */
  const [adding, setAdding] = useState<string | null>(null);
  const update = useUpdatePlace();
  const list = useRef<HTMLDivElement>(null);

  const { mapStops, missing } = useMemo(() => {
    const mapStops: MapStop[] = [];
    const missing: { id: string; label: string }[] = [];
    for (const s of stops) {
      const label = [stopLabel(s, tStop), s.address].filter(Boolean).join(" · ");
      const at = parseCoords(s.coords) ?? placed[s.id];
      if (at) {
        mapStops.push({
          id: s.id,
          letter: tStop(s.type).charAt(0),
          label,
          color: STOP_COLOR[s.type] ?? "#d97706",
          at,
        });
      } else if (s.type !== "CROSSING") missing.push({ id: s.id, label });
    }
    if (!mapStops.length && placed[FREE_POINT]) {
      mapStops.push({ id: FREE_POINT, letter: "•", label: "", color: "#1d4ed8", at: placed[FREE_POINT] });
    }
    return { mapStops, missing };
  }, [stops, placed, tStop]);

  // The route changed by hand; remembered for the trip in this browser.
  const tripKey = stops[0]?.id ?? "";
  const [vias, setVias] = useState<Via[]>(() => (tripKey ? loadVias(tripKey) : []));
  const changeVias = (next: Via[]) => {
    setVias(next);
    if (tripKey) storeVias(tripKey, next);
  };
  const points = useMemo(() => waypointsOf(mapStops, vias).map((w) => w.at), [mapStops, vias]);
  const addVia = (grab: LatLng, at: LatLng) =>
    changeVias(insertVia(mapStops, vias, line, grab, { id: crypto.randomUUID(), at }));
  const [satellite, setSatellite] = useState(false);
  const [focus, setFocus] = useState<{ at: LatLng } | null>(null);

  const { data: found, isFetching: routing } = useTruckRoute(points);
  const route = points.length > 1 ? found : null;
  const line = route?.line ?? points;
  const fitKey = mapStops.map((s) => formatCoords({ lat: s.at[0], lng: s.at[1] })).join() + !!route;
  const km = chosenKm ?? (route ? ROAD_KM : STRAIGHT_KM);

  const pins = useMemo(() => {
    const at = parseCoords(adding);
    return at
      ? [...mapStops, { id: NEW_PLACE, letter: "+", label: t("newPlace"), color: "#101828", at }]
      : mapStops;
  }, [mapStops, adding, t]);

  const { data, isFetching, isError, refetch } = useRoadPlaces(line, km, !routing);
  const { data: saved } = useSavedParkings();
  const near = useMemo(() => placesNear(line, km, data?.places ?? [], saved ?? []), [line, km, data, saved]);
  const counts = useMemo(() => {
    const c = {} as Record<Category, number>;
    for (const p of near) c[p.category] = (c[p.category] ?? 0) + 1;
    return c;
  }, [near]);
  const places = useMemo(() => filterPlaces(near, filter), [near, filter]);
  const selected = places.find((p) => p.id === selectedId) ?? null;
  const index = selected ? places.indexOf(selected) : -1;
  const shown = places.slice(0, Math.max(limit, index + 1));

  // Picked on the map: show its row.
  useEffect(() => {
    if (!selectedId) return;
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const select = (id: string) => {
    setSelectedId(id);
    setSaving(false);
    setAdding(null);
  };
  const kindOf = (p: MapPlace) => t(p.restArea ? "restArea" : `single.${p.category}`);
  const title = (p: MapPlace) => p.name || kindOf(p);
  const facts = (p: MapPlace) =>
    [
      line.length > 1 ? t("fromStart", { km: Math.round(p.atKm) }) : null,
      t("aside", { km: p.offKm < 1 ? "<1" : Math.round(p.offKm) }),
      p.capacity ? t("capacity", { count: p.capacity }) : null,
      p.guarded ? tPlan("guarded") : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const full = parkings.filter((p) => p.name.trim() || p.coords.trim() || p.address.trim()).length >= MAX_PARKINGS;
  const added = selected ? inPlan(selected, parkings) : false;
  const google = selected
    ? `https://www.google.com/maps?q=${encodeURIComponent(formatCoords(selected))}`
    : "";

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[min(860px,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl"
        // Esc while pointing at the map only stops the pointing.
        onEscapeKeyDown={(e) => {
          if (!placing) return;
          e.preventDefault();
          setPlacing(null);
        }}
      >
        <div className="flex flex-wrap items-baseline gap-x-3 border-b px-4 py-3 pr-12">
          <DialogTitle className="text-base">{t("title")}</DialogTitle>
          <DialogDescription className="truncate text-sm">{subtitle}</DialogDescription>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2">
          <div className="mr-2 flex items-center gap-1.5" role="group" aria-label={t("distance")}>
            <span className="text-xs text-muted-foreground">{t("distance")}</span>
            {DISTANCES.map((d) => (
              <Chip key={d} on={km === d} onClick={() => setKm(d)}>
                {t("km", { km: d })}
              </Chip>
            ))}
          </div>
          {CATEGORIES.map((c) => (
            <Chip
              key={c}
              on={filter.categories.includes(c)}
              color={CATEGORY_COLOR[c]}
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

        {placing ? (
          <div className="flex items-center gap-2 border-b bg-accent px-4 py-2 text-sm" role="status">
            <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {t("tapMap")} {missing.find((m) => m.id === placing)?.label}
            </span>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPlacing(null)}>
              <X className="h-4 w-4" aria-hidden="true" />
              {t("stopPlacing")}
            </Button>
          </div>
        ) : missing.length > 0 ? (
          <div className="flex max-h-28 flex-col gap-1 overflow-y-auto border-b bg-muted px-4 py-2 text-sm">
            <span className="text-xs text-muted-foreground">{t("noCoords")}</span>
            {missing.map((m) => (
              <div key={m.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate" title={m.label}>
                  {m.label}
                </span>
                <button
                  type="button"
                  className="shrink-0 text-xs font-medium text-primary hover:underline"
                  onClick={() => setPlacing(m.id)}
                >
                  {t("showOnMap")}
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="relative min-h-0 flex-1 bg-muted">
            <ParkingMap
              line={line}
              road={!!route}
              stops={pins}
              places={places}
              selectedId={selected?.id ?? null}
              placing={!!placing}
              label={t("mapLabel")}
              satellite={satellite}
              vias={vias}
              viaTitle={t("viaHint")}
              fitKey={fitKey}
              focus={focus}
              onPullRoute={addVia}
              onMoveVia={(id, at) => changeVias(vias.map((v) => (v.id === id ? { ...v, at } : v)))}
              onRemoveVia={(id) => changeVias(vias.filter((v) => v.id !== id))}
              onSelect={select}
              onPlace={(at) => {
                if (!placing) return;
                if (placing === NEW_VIA) addVia(at, at);
                else if (placing === NEW_PLACE) setAdding(formatCoords({ lat: at[0], lng: at[1] }));
                else setPlaced((p) => ({ ...p, [placing]: at }));
                setPlacing(null);
              }}
            />
            <div className="pointer-events-none absolute top-2 left-2 flex max-w-[calc(100%-4rem)] flex-col items-start gap-1.5 *:pointer-events-auto">
              <div className="flex overflow-hidden rounded-md border bg-background text-xs shadow-sm" role="group" aria-label={t("mapView")}>
                {[false, true].map((sat) => (
                  <button
                    key={String(sat)}
                    type="button"
                    aria-pressed={satellite === sat}
                    onClick={() => setSatellite(sat)}
                    className={cn("px-2.5 py-1.5", satellite === sat ? "bg-primary text-primary-foreground" : "hover:bg-accent")}
                  >
                    {t(sat ? "satellite" : "scheme")}
                  </button>
                ))}
              </div>
              {line.length > 1 && (
                <div className="rounded-md border bg-background px-2.5 py-1.5 text-xs shadow-sm">
                  <p role="status">
                    {routing
                      ? t("routing")
                      : route
                        ? t("truckRoute", {
                            km: route.km,
                            h: Math.floor(route.minutes / 60),
                            min: route.minutes % 60,
                          })
                        : t("straightLine")}
                  </p>
                  {route && <p className="text-muted-foreground">© TomTom · {t("pullHint")}</p>}
                  <div className="mt-1 flex flex-wrap gap-x-3">
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      onClick={() => setPlacing(NEW_VIA)}
                    >
                      {t("addVia")}
                    </button>
                    {vias.length > 0 && (
                      <button
                        type="button"
                        className="text-primary hover:underline"
                        onClick={() => changeVias([])}
                      >
                        {t("resetRoute")}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col border-t md:w-80 md:flex-none md:border-t-0 md:border-l">
            <div className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground" role="status">
              {line.length > 0 && t("found", { count: places.length })}
              {(isFetching || routing) && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <button
                type="button"
                className="ml-auto inline-flex items-center gap-1 font-medium text-primary hover:underline"
                onClick={() => {
                  setSelectedId(null);
                  setAdding("");
                }}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {t("newPlace")}
              </button>
            </div>
            <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
              {line.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-sm text-muted-foreground">
                  {t("noRoute")}
                  <Button type="button" size="sm" variant="outline" onClick={() => setPlacing(FREE_POINT)}>
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    {t("searchHere")}
                  </Button>
                </div>
              ) : isError ? (
                <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-sm text-muted-foreground">
                  {t("failed")}
                  <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
                    {t("retry")}
                  </Button>
                </div>
              ) : (
                <>
                  {!isFetching && !routing && places.length === 0 && (
                    <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t("nothing")}</p>
                  )}
                  {shown.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={p.id === selectedId}
                      onClick={() => select(p.id)}
                      className={cn(
                        "flex w-full items-start gap-2 border-b px-4 py-2 text-left hover:bg-accent",
                        p.id === selectedId && "bg-accent",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1.5 size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: CATEGORY_COLOR[p.category] }}
                      />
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
                      </span>
                      {inPlan(p, parkings) && (
                        <Check className="mt-1 h-4 w-4 shrink-0 text-primary" aria-label={t("inPlan")} />
                      )}
                    </button>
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
                  {data?.truncated && (
                    <p className="px-4 py-2 text-xs text-muted-foreground">{t("truncated")}</p>
                  )}
                </>
              )}
            </div>

            {adding !== null && (
              <div className="max-h-[60%] overflow-y-auto border-t p-4 text-sm">
                <p className="mb-2 font-medium">{t("newPlace")}</p>
                <SaveForm
                  initial={{ name: "", category: "free", guarded: false }}
                  position={adding}
                  onPosition={setAdding}
                  onPointAtMap={() => setPlacing(NEW_PLACE)}
                  onDone={(savedId) => {
                    setAdding(null);
                    if (savedId) setSelectedId(`saved:${savedId}`);
                  }}
                />
              </div>
            )}
            {selected && (
              <div className="flex max-h-[50%] flex-col gap-2 overflow-y-auto border-t p-4 text-sm">
                <div>
                  <p className="font-medium break-words">{title(selected)}</p>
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
                    {selected.savedId && (
                      <FactsPicker
                        value={selected.category}
                        disabled={update.isPending}
                        onChange={(c) =>
                          update.mutate(
                            { id: selected.savedId!, ...FACTS[c] },
                            { onError: () => toast.error(tPlan("failed")) },
                          )
                        }
                      />
                    )}
                    <Button
                      type="button"
                      variant={added ? "outline" : "default"}
                      disabled={!added && full}
                      onClick={() => (added ? onRemove(selected) : onAdd(toParkingDraft(selected)))}
                    >
                      {added ? (
                        <X className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      )}
                      {added ? t("removeFromPlan") : full ? t("planFull", { max: MAX_PARKINGS }) : t("addToPlan")}
                    </Button>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <button
                        type="button"
                        className="text-primary hover:underline"
                        onClick={() => {
                          setSatellite(true);
                          setFocus({ at: [selected.lat, selected.lng] });
                        }}
                      >
                        {t("lookClose")}
                      </button>
                      {line.length > 1 && (
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() => addVia([selected.lat, selected.lng], [selected.lat, selected.lng])}
                        >
                          {t("routeHere")}
                        </button>
                      )}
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
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-3 border-t px-4 py-2 text-xs text-muted-foreground">
              {t("booking")}
              {BOOKING.map((b) => (
                <OutLink key={b.name} url={b.url}>
                  {b.name}
                </OutLink>
              ))}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
