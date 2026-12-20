import { describe, expect, it } from "vitest";
import type { TripStatus } from "@/hooks/use-trips";
import {
  boardMove,
  columnForStatus,
  loadedAfter,
  statusSteps,
  groupBoard,
  matchesBoardTruck,
  relativeDay,
  windowText,
  type BoardTruck,
} from "@/lib/planner";

const truck = (id: string, over: Partial<BoardTruck> = {}): BoardTruck => ({
  id,
  plate: id,
  column: "FREE",
  manager: null,
  driver: { id: `d-${id}`, firstName: "Олег", lastName: "Коваль", avatar: null },
  trip: null,
  queued: 0,
  lastDelivery: null,
  lastMessage: null,
  ...over,
});

const trip = (late = false) => ({
  id: "t",
  title: "Poznań → Milano",
  status: "ON_WAY" as const,
  orderNumber: "ZL 1546574",
  nextStop: null,
  late,
});

describe("planner board", () => {
  it("searches plate, driver, trip title and order number, spaces ignored", () => {
    const t = truck("WGM 4821K", { trip: trip() });
    expect(matchesBoardTruck(t, "wgm4821")).toBe(true);
    expect(matchesBoardTruck(t, "олег ков")).toBe(true);
    expect(matchesBoardTruck(t, "milano")).toBe(true);
    expect(matchesBoardTruck(t, "1546574")).toBe(true);
    expect(matchesBoardTruck(t, "rotterdam")).toBe(false);
  });

  it("groups by column, late first, then unread, then plate", () => {
    const trucks = [
      truck("C", { column: "LOADING", trip: trip() }),
      truck("B", { column: "LOADING", trip: trip() }),
      truck("A", { column: "LOADING", trip: trip() }),
      truck("Z", { column: "LOADING", trip: trip(true) }),
      truck("F"),
    ];
    const unread = (t: BoardTruck) => (t.id === "C" ? 2 : 0);
    const g = groupBoard(trucks, "", unread);
    expect(g.LOADING.map((t) => t.id)).toEqual(["Z", "C", "A", "B"]);
    expect(g.FREE.map((t) => t.id)).toEqual(["F"]);
    expect(g.QUEUED).toEqual([]);
  });

  it("names today / tomorrow / yesterday from the board clock", () => {
    const now = "2026-12-31 23:10";
    expect(relativeDay("2026-12-31", now)).toBe("today");
    expect(relativeDay("2027-01-01", now)).toBe("tomorrow");
    expect(relativeDay("2026-12-30", now)).toBe("yesterday");
    expect(relativeDay("2027-01-05", now)).toBeNull();
  });

  it("prints a time window", () => {
    expect(windowText({ windowStart: "08:00", windowEnd: "10:00" })).toBe("08:00–10:00");
    expect(windowText({ windowStart: "08:00", windowEnd: null })).toBe("08:00");
    expect(windowText({ windowStart: null, windowEnd: null })).toBe("");
  });

  it("maps a drop between columns to a status or the new-task form", () => {
    const at = (column: BoardTruck["column"], scheduled = false) => ({ column, scheduled });
    expect(boardMove(at("FREE"), "QUEUED")).toEqual({ kind: "newTask" });
    expect(boardMove(at("FREE"), "LOADING")).toBeNull();
    expect(boardMove(at("QUEUED"), "QUEUED")).toBeNull();
    expect(boardMove(at("QUEUED"), "LOADING")).toEqual({ kind: "status", status: "ON_WAY", backward: false });
    expect(boardMove(at("LOADING"), "UNLOADING")).toEqual({ kind: "status", status: "LOADED", backward: false });
    expect(boardMove(at("UNLOADING"), "FREE")).toEqual({ kind: "status", status: "DELIVERED", backward: false });
    expect(boardMove(at("UNLOADING"), "LOADING")).toBeNull();
    expect(boardMove(at("LOADING"), "QUEUED")).toEqual({ kind: "status", status: "ACCEPTED", backward: true });
  });

  it("puts a truck in and out of Запланована without touching its trip", () => {
    expect(boardMove({ column: "LOADING" }, "SCHEDULED")).toEqual({ kind: "schedule" });
    expect(boardMove({ column: "FREE" }, "SCHEDULED")).toEqual({ kind: "schedule" });
    expect(boardMove({ column: "LOADING", scheduled: true }, "SCHEDULED")).toBeNull();
    expect(boardMove({ column: "LOADING", scheduled: true }, "LOADING")).toEqual({ kind: "unschedule" });
    expect(boardMove({ column: "LOADING", scheduled: true }, "UNLOADING")).toEqual({
      kind: "status",
      status: "LOADED",
      backward: false,
      unschedule: true,
    });
    expect(boardMove({ column: "FREE", scheduled: true }, "LOADING")).toBeNull();
  });

  it("shows a planned truck in Запланована, whatever its trip", () => {
    const cols = groupBoard([truck("a", { column: "LOADING", scheduled: true }), truck("b", { column: "LOADING" })], "");
    expect(cols.SCHEDULED.map((t) => t.id)).toEqual(["a"]);
    expect(cols.LOADING.map((t) => t.id)).toEqual(["b"]);
  });

  it("keeps a loaded trip on the unloading side when it is on the road again", () => {
    expect(columnForStatus("ON_WAY", true)).toBe("UNLOADING");
    expect(columnForStatus("ON_SITE", true)).toBe("UNLOADING");
    expect(columnForStatus("ON_WAY")).toBe("LOADING");
    expect(loadedAfter("LOADED")).toBe(true);
    expect(loadedAfter("ON_WAY", true)).toBe(true);
    expect(loadedAfter("ACCEPTED", true)).toBe(false);
  });

  it("builds the status strip: what happened, then what is ahead", () => {
    const ev = (to: TripStatus) => ({ to, at: "2026-12-20T10:00:00Z", actorName: null, actorRole: null });
    const fresh = statusSteps({ createdAt: "2026-12-20T08:00:00Z", events: [] });
    expect(fresh.done.map((s) => s.status)).toEqual(["ASSIGNED"]);
    expect(fresh.ahead.map((s) => s.status)).toEqual(["ACCEPTED", "ON_WAY", "ON_SITE", "LOADED", "DELIVERED"]);
    const toUnload = statusSteps({ createdAt: "x", events: [ev("ON_WAY"), ev("LOADED"), ev("ON_WAY")] });
    expect(toUnload.done.map((s) => s.status)).toEqual(["ASSIGNED", "ON_WAY", "LOADED", "ON_WAY"]);
    expect(toUnload.ahead.map((s) => s.status)).toEqual(["DELIVERED"]);
    const restarted = statusSteps({ createdAt: "x", events: [ev("LOADED"), ev("ACCEPTED")] });
    expect(restarted.ahead[0].status).toBe("ON_WAY");
  });
});
