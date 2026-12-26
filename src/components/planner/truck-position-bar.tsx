"use client";

import { useFormatter, useTranslations } from "next-intl";
import { MapPin, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AddressSearch } from "@/components/planner/address-search";
import { formatCoords, type LatLng, type TruckPosition } from "@/lib/road-places";

/** "Де зараз машина": typed, pasted or tapped; the route then starts there. */
export function TruckPositionBar({
  position,
  stops,
  nextId,
  onSet,
  onNext,
  onPointAtMap,
}: {
  position: TruckPosition | null;
  /** The trip's stops that are on the map. */
  stops: { id: string; label: string }[];
  nextId: string | null;
  onSet: (at: LatLng | null) => void;
  onNext: (id: string) => void;
  onPointAtMap: () => void;
}) {
  const t = useTranslations("planner.parkingMap");
  const format = useFormatter();

  if (position) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <span className="inline-flex items-center gap-1.5">
          <Truck className="h-4 w-4 text-primary" aria-hidden="true" />
          {t("truckAt", {
            at: formatCoords({ lat: position.at[0], lng: position.at[1] }),
            time: format.dateTime(position.time, { hour: "2-digit", minute: "2-digit" }),
          })}
        </span>
        {stops.length > 0 && (
          <label className="inline-flex min-w-0 items-center gap-1.5">
            <span className="text-muted-foreground">{t("goesTo")}</span>
            <select
              className="h-8 max-w-64 min-w-0 rounded-md border bg-background px-2 text-sm"
              value={nextId ?? ""}
              onChange={(e) => onNext(e.target.value)}
            >
              {stops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={() => onSet(null)}>
          <X className="h-4 w-4" aria-hidden="true" />
          {t("clearPosition")}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="w-full">
        <AddressSearch label={t("truckNow")} onPick={(p) => onSet(p.at)} />
      </div>
      <Button type="button" size="sm" variant="ghost" onClick={onPointAtMap}>
        <MapPin className="h-4 w-4" aria-hidden="true" />
        {t("showOnMap")}
      </Button>
    </div>
  );
}
