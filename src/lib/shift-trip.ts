import { stopLabel } from "@/lib/stop-types";
import { formatStopWindow } from "@/components/truck-detail-panel/utils";
import type { StopType, TripStop } from "@/hooks/use-trips";

/** What the server answers after moving a trip's dates: the moved stops and whom to tell. */
export interface ShiftedTrip {
  id: string;
  title: string;
  orderNumber: string | null;
  driverId: string;
  managerId: string;
  stops: TripStop[];
}

/** The driver's chat message about the new dates, in the dispatcher's language. */
export function composeShiftMessage(
  trip: ShiftedTrip,
  header: string,
  typeLabel: (type: StopType) => string,
): string {
  const name = `${trip.title}${trip.orderNumber ? ` (№ ${trip.orderNumber})` : ""}`;
  return [
    `${header}: ${name}`,
    ...trip.stops.map((s) =>
      [`${stopLabel(s, typeLabel)}: ${formatStopWindow(s)}`, s.address?.trim()].filter(Boolean).join(" · "),
    ),
  ].join("\n");
}
