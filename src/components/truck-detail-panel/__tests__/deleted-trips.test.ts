import { describe, it, expect } from "vitest";
import { currentTrip } from "../utils";
import { lastFinishedTrip } from "../no-trip";

const mk = (
  id: string,
  status: string,
  extra: { deletedAt?: string | null; updatedAt?: string } = {},
) => ({
  id,
  status,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: extra.updatedAt ?? "2026-12-01T00:00:00.000Z",
  deletedAt: extra.deletedAt ?? null,
});

describe("deleted trips are never live", () => {
  it("currentTrip skips a deleted in-progress trip", () => {
    const trips = [
      mk("gone", "ON_WAY", { deletedAt: "2026-12-10T00:00:00.000Z" }),
      mk("next", "ASSIGNED"),
    ];
    expect(currentTrip(trips)?.id).toBe("next");
  });

  it("currentTrip is null when only deleted trips are open", () => {
    expect(
      currentTrip([mk("gone", "ASSIGNED", { deletedAt: "2026-12-10T00:00:00.000Z" })]),
    ).toBeNull();
  });

  it("lastFinishedTrip ignores a deleted delivered trip", () => {
    const trips = [
      mk("old", "DELIVERED", { updatedAt: "2026-11-01T00:00:00.000Z" }),
      mk("newer-deleted", "DELIVERED", {
        updatedAt: "2026-12-05T00:00:00.000Z",
        deletedAt: "2026-12-06T00:00:00.000Z",
      }),
    ];
    expect(lastFinishedTrip(trips)?.id).toBe("old");
  });
});
