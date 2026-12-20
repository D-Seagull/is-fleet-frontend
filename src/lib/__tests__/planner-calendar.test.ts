import { describe, expect, it } from "vitest";
import {
  calendarDays,
  calendarRow,
  placeCode,
  tripProgress,
  weekStart,
  type CalendarStop,
  type CalendarTrip,
} from "@/lib/planner-calendar";

const stop = (id: string, type: CalendarStop["type"], windowDate: string | null, address = "", windowStart: string | null = null): CalendarStop => ({
  id,
  type,
  order: 0,
  name: null,
  address,
  windowDate,
  windowStart,
  windowEnd: null,
  windowEndDate: null,
});
const trip = (id: string, stops: CalendarStop[], extra: Partial<CalendarTrip> = {}): CalendarTrip => ({
  id,
  truckId: "T",
  title: id,
  status: "ON_WAY",
  orderNumber: null,
  stops,
  loaded: false,
  current: true,
  ...extra,
});

describe("planner calendar", () => {
  it("starts the week on Monday and lists the days", () => {
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday
    expect(weekStart("2026-12-21")).toBe("2026-12-21"); // Monday
    expect(calendarDays("2026-12-30", 3)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("reads country and postcode from an address", () => {
    expect(placeCode("Port Gdańsk, ul. Kontenerowa 7, 80-557 Gdańsk, Polska")).toBe("PL 80-557");
    expect(placeCode("Lager, Colditzstraße 34, D-12099 Berlin")).toBe("DE 12099");
    expect(placeCode("Sklad Libeň, Sokolovská 186, 190 00 Praha 9, Česko")).toBe("CZ 190 00");
    expect(placeCode("GB PR5 8AD")).toBe("GB PR5 8AD");
    expect(placeCode("Unit 76-80 Banksfield Place Walton, GB-PR5 8AD Preston")).toBe("GB PR5 8AD");
    expect(placeCode("Forgital Spa, Via della Tecnica 15, I-36010 Velo D'Astico")).toBe("IT 36010");
    expect(placeCode("ts")).toBeNull();
  });

  it("shows progress by the order's steps", () => {
    expect(tripProgress({ status: "ASSIGNED", loaded: false })).toBe(0);
    expect(tripProgress({ status: "LOADED", loaded: true })).toBe(57);
    expect(tripProgress({ status: "DELIVERED", loaded: true })).toBe(100);
  });

  it("lays trips over the days, with stops, transit and plans", () => {
    const days = calendarDays("2026-12-14", 7);
    const a = trip("a", [stop("l", "LOADING", "2026-12-14", "02094 Київ, Україна", "08:00"), stop("p", "PARKING", "2026-12-15"), stop("u", "UNLOADING", "2026-12-17", "80-557 Gdańsk, Polska")]);
    const b = trip("b", [stop("l2", "LOADING", "2026-12-17"), stop("u2", "UNLOADING", "2026-12-19")], { current: false, status: "ASSIGNED" });
    const row = calendarRow("T", days, [a, b], [
      { truckId: "T", date: "2026-12-14", sent: true },
      { truckId: "T", date: "2026-12-15", sent: false },
      { truckId: "X", date: "2026-12-16", sent: true },
    ]);
    expect(row.bars.map((x) => [x.trip.id, x.start, x.end, x.lane])).toEqual([["a", 0, 3, 0], ["b", 3, 5, 1]]);
    expect(row.lanes).toBe(2);
    expect(row.cells[0]).toMatchObject({ plan: "sent", transit: false });
    expect(row.cells[0].chips[0]).toMatchObject({ type: "LOADING", place: "UA 02094", time: "08:00" });
    // The parking is not shown: the day reads as transit.
    expect(row.cells[1]).toMatchObject({ plan: "draft", transit: true, chips: [] });
    expect(row.cells[2].plan).toBeNull();
    expect(row.cells[3].chips.map((c) => c.stopId)).toEqual(["u", "l2"]);
    expect(row.cells[3].bar?.trip.id).toBe("a");
    expect(row.cells[6]).toMatchObject({ bar: null, transit: false });
  });

  it("clips trips running past the shown days and skips undated ones", () => {
    const days = calendarDays("2026-12-14", 7);
    const long = trip("long", [stop("l", "LOADING", "2026-12-10"), stop("u", "UNLOADING", "2026-12-25")]);
    const row = calendarRow("T", days, [long, trip("none", [stop("x", "LOADING", null)])], []);
    expect(row.bars).toHaveLength(1);
    expect(row.bars[0]).toMatchObject({ start: 0, end: 6, cutStart: true, cutEnd: true });
  });
});
