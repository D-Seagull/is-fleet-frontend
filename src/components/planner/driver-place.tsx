"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Loader2, MessageSquare, Navigation, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDriverLocation, type AskState, type DriverLocation } from "@/hooks/use-driver-location";
import type { LatLng } from "@/lib/road-places";

/** Why nobody can be asked. */
function reasonOf({ driver, allowed, away }: DriverLocation) {
  if (!driver) return "noDriver";
  if (away) return "away";
  return allowed ? "denied" : "old";
}

/**
 * "Де водій" among the buttons over the map, and under them how it goes.
 * Give it the truck as `key`: a question belongs to one truck.
 */
export function DriverPlace({ truckId, onShow }: { truckId: string; onShow: (at: LatLng) => void }) {
  const t = useTranslations("planner.driverPlace");
  const tActions = useTranslations("common.actions");
  const format = useFormatter();
  const { data, state, busy, ask, close } = useDriverLocation(truckId);
  // An older server doesn't know it, an older driver app can't answer:
  // the button comes by itself with the app that can.
  if (!data?.allowed) return null;

  const { position } = data;
  const reason = reasonOf(data);
  /** The time, with the day unless it is today. */
  const clock = (time: number) =>
    format.dateTime(time, {
      hour: "2-digit",
      minute: "2-digit",
      ...(new Date(time).toDateString() !== new Date().toDateString() && { day: "2-digit", month: "2-digit" }),
    });
  const time = position ? clock(position.time) : "";
  const text = (s: AskState): string => {
    switch (s.is) {
      case "waiting":
        return t(s.way === "AUTO" ? "waiting" : "waitingDriver");
      case "got":
        return t("got", { time });
      case "silent":
        if (s.way === "DRIVER") return t("noAnswer");
        return position ? t("gotOld", { time }) : t("silent");
      case "no":
        return t(reason);
      case "failed":
        return t("failed");
    }
  };
  const canAskDriver = state?.is === "silent" || (state?.is === "no" && reason === "denied");
  const canShow = !!position && (state?.is === "got" || (state?.is === "silent" && state.way === "AUTO"));

  return (
    <>
      <button
        type="button"
        className="pointer-events-auto flex h-9 shrink-0 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-sm whitespace-nowrap transition-colors hover:border-primary disabled:opacity-60"
        disabled={busy}
        onClick={() => ask("AUTO")}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Navigation className="h-4 w-4 text-primary" aria-hidden="true" />
        )}
        {t("button")}
      </button>
      {state && (
        <div className="order-last flex basis-full shadow-none!">
          <div className="pointer-events-auto flex max-w-full animate-in flex-wrap items-center gap-x-2 rounded-xl border bg-background py-1 pr-1 pl-3 text-sm shadow-lg duration-300 fade-in motion-reduce:animate-none">
            <span role="status" className="min-w-0 py-1">
              {text(state)}
            </span>
            {canShow && (
              <Button type="button" size="sm" variant="ghost" onClick={() => onShow(position!.at)}>
                <Navigation className="h-4 w-4" aria-hidden="true" />
                {t("show")}
              </Button>
            )}
            {canAskDriver && (
              <Button type="button" size="sm" variant="ghost" onClick={() => ask("DRIVER")}>
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                {t("askDriver")}
              </Button>
            )}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={tActions("close")}
              onClick={close}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
