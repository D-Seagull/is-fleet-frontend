import { describe, expect, it } from "vitest";
import {
  boardMove,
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
    expect(g.PLANNED).toEqual([]);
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
    expect(boardMove("FREE", "PLANNED")).toEqual({ kind: "newTask" });
    expect(boardMove("FREE", "LOADING")).toBeNull();
    expect(boardMove("PLANNED", "PLANNED")).toBeNull();
    expect(boardMove("PLANNED", "LOADING")).toEqual({ kind: "status", status: "ON_WAY", backward: false });
    expect(boardMove("LOADING", "UNLOADING")).toEqual({ kind: "status", status: "LOADED", backward: false });
    expect(boardMove("UNLOADING", "FREE")).toEqual({ kind: "status", status: "DELIVERED", backward: false });
    expect(boardMove("UNLOADING", "LOADING")).toEqual({ kind: "status", status: "ON_SITE", backward: true });
    expect(boardMove("LOADING", "PLANNED")).toEqual({ kind: "status", status: "ACCEPTED", backward: true });
  });
});
