"use client";

import { useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, MapPin, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFindPosition } from "@/hooks/use-road-places";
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
  const id = useId();
  const [text, setText] = useState("");
  const find = useFindPosition();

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
    <form
      className="flex flex-wrap items-center gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim() || find.isPending) return;
        find.mutate(text.trim(), {
          onSuccess: (at) => (at ? onSet(at) : toast.error(t("badPosition"))),
          onError: () => toast.error(t("badPosition")),
        });
      }}
    >
      <label htmlFor={id} className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <Truck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        {t("truckNow")}
      </label>
      <Input
        id={id}
        className="h-8 max-w-sm min-w-40 flex-1"
        value={text}
        maxLength={2000}
        placeholder={t("position")}
        onChange={(e) => setText(e.target.value)}
      />
      <Button type="submit" size="sm" variant="outline" disabled={!text.trim() || find.isPending}>
        {find.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {t("setPosition")}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onPointAtMap}>
        <MapPin className="h-4 w-4" aria-hidden="true" />
        {t("showOnMap")}
      </Button>
    </form>
  );
}
