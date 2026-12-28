import { describe, expect, it } from "vitest";
import type { Trip, TripStop } from "@/hooks/use-trips";
import { keepVias, lineUntil, previousUnloading, showVias } from "@/lib/empty-leg";
import { anchorVias, HERE, type LatLng, type Via } from "@/lib/road-places";

const stop = (id: string, type: TripStop["type"], order: number) => ({ id, type, order }) as TripStop;
const trip = (id: string, day: number, over: Partial<Trip> = {}) =>
  ({
    id,
    status: "DELIVERED",
    createdAt: `2026-12-${String(day).padStart(2, "0")}T08:00:00Z`,
    stops: [stop(`${id}-u2`, "UNLOADING", 2), stop(`${id}-l`, "LOADING", 0), stop(`${id}-u1`, "UNLOADING", 1)],
    ...over,
  }) as Trip;
const via = (id: string, after: string): Via => ({ id, after, at: [52, 11] });

describe("previousUnloading", () => {
  const trips = [
    trip("wait", 12, { status: "ASSIGNED" }),
    trip("now", 10, { status: "ON_WAY" }),
    trip("gone", 9, { deletedAt: "2026-12-09T10:00:00Z" }),
    trip("last", 8),
    trip("older", 5),
  ];
  it("is the last unloading of the trip delivered before", () =>
    expect(previousUnloading(trips, "now")?.id).toBe("last-u2"));
  it("for a waiting trip it is the one driven now", () =>
    expect(previousUnloading(trips, "wait", "now")?.id).toBe("now-u2"));
  it("is nothing for the first trip or without a trip", () => {
    expect(previousUnloading([trips[1]], "now")).toBeNull();
    expect(previousUnloading(trips, undefined)).toBeNull();
  });
});

describe("points of the route are kept", () => {
  it("those of the empty leg don't depend on the trip before", () => {
    const kept = keepVias([via("e", "prev"), via("a", "l")], [], [], "prev");
    expect(kept.map((v) => v.after)).toEqual(["", "l"]);
    expect(showVias(kept, "other").map((v) => v.after)).toEqual(["other", "l"]);
    expect(showVias(kept, undefined)).toBe(kept);
  });

  it("those behind the truck survive a change", () => {
    const stops: { id: string; at: LatLng }[] = [
      { id: "l", at: [52, 10] },
      { id: "u", at: [52, 13] },
    ];
    const note = [via("start", ""), { ...via("v", "l"), at: [52, 12.5] as LatLng }];
    const now = anchorVias(stops, note, "u", [52, 12]);
    expect(now.some((v) => v.id === "start")).toBe(false);
    const shown = now.filter((v) => v.after === HERE);
    const ids = (list: Via[]) => list.map((v) => v.id).sort();
    expect(ids(keepVias([...now, via("new", HERE)], [...now, ...note], shown, undefined))).toEqual(["new", "start", "v"]);
    // Taken off by hand: gone.
    expect(ids(keepVias(now.filter((v) => v.id !== "v"), [...now, ...note], shown, undefined))).toEqual(["start"]);
  });
});

it("cuts the line at the loading", () => {
  const line: LatLng[] = [[52, 10], [52, 11], [52, 12], [52, 13]];
  expect(lineUntil(line, [52, 11.5])).toEqual([[52, 10], [52, 11], [52, 11.5]]);
  expect(lineUntil(line, [52, 13])).toEqual([[52, 10], [52, 11], [52, 12], [52, 13]]);
});
