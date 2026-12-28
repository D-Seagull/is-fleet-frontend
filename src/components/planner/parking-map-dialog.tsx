"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NEW_VIA, ParkingMapBody, RouteStatus } from "@/components/planner/parking-map-body";
import { TruckPositionBar } from "@/components/planner/truck-position-bar";
import { mapNoteKeys, useMapNotes } from "@/hooks/use-map-notes";
import { usePreviousStop, useTripRoute } from "@/hooks/use-trip-route";
import type { TripStop } from "@/hooks/use-trips";
import type { ParkingDraft } from "@/lib/day-plan";
import { HERE, type MapPlace } from "@/lib/road-places";

export interface ParkingMapDialogProps {
  onOpenChange: (open: boolean) => void;
  /** "DW6RR90 · Познань → Ганновер" */
  subtitle: string;
  truckId: string;
  /** The load is on: the truck goes to an unloading. */
  loaded: boolean;
  /** Stops of the current trip, in order. */
  stops: TripStop[];
  /** Parkings already in the plan's form. */
  parkings: ParkingDraft[];
  onAdd: (p: ParkingDraft) => void;
  onRemove: (p: MapPlace) => void;
}

/** "Вибрати на карті" of the day plan. */
export function ParkingMapDialog(props: ParkingMapDialogProps) {
  const { loading } = useMapNotes(mapNoteKeys(props.truckId, props.stops));
  const { previous, loading: previousLoading } = usePreviousStop(props.truckId, props.stops[0]?.tripId);
  return loading || previousLoading ? null : <LoadedMapDialog {...props} previous={previous} />;
}

function LoadedMapDialog({
  onOpenChange,
  subtitle,
  truckId,
  loaded,
  stops,
  parkings,
  onAdd,
  onRemove,
  previous,
}: ParkingMapDialogProps & { previous: TripStop | null }) {
  const t = useTranslations("planner.parkingMap");
  const trip = useTripRoute({ truckId, loaded, stops, previous });
  const [placing, setPlacing] = useState<string | null>(null);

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
        <ParkingMapBody
          trip={trip}
          truckId={truckId}
          placing={placing}
          onPlacing={setPlacing}
          parkings={parkings}
          onAdd={onAdd}
          onRemove={onRemove}
          onDone={() => onOpenChange(false)}
          listOpen
          panel={
            <div className="flex flex-col gap-3 p-4">
              <RouteStatus trip={trip} />
              <TruckPositionBar
                position={trip.position}
                stops={trip.allStops}
                nextId={trip.nextId}
                onSet={trip.setHere}
                onNext={trip.setNext}
                onPointAtMap={() => setPlacing(HERE)}
              />
              {trip.missing.length > 0 && (
                <div className="flex flex-col gap-1 border-t pt-3 text-sm">
                  <span className="text-xs text-muted-foreground">{t("noCoords")}</span>
                  {trip.missing.map((m) => (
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
              )}
              <div className="flex flex-wrap gap-x-4 text-xs">
                <button type="button" className="text-primary hover:underline" onClick={() => setPlacing(NEW_VIA)}>
                  {t("addVia")}
                </button>
                {trip.changed && (
                  <button type="button" className="text-primary hover:underline" onClick={trip.reset}>
                    {t("resetRoute")}
                  </button>
                )}
              </div>
              {trip.route && <p className="text-xs text-muted-foreground">{t("pullHint")}</p>}
            </div>
          }
        />
      </DialogContent>
    </Dialog>
  );
}
