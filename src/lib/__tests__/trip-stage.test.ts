import { describe, expect, it } from "vitest";
import { TRIP_STAGES, stageFields, tripStage } from "../trip-stage";
import { currentTrip } from "@/components/truck-detail-panel/utils";

describe("trip stage", () => {
  it("splits ON_SITE by the place", () => {
    expect(tripStage({ status: "ON_SITE" })).toBe("ON_SITE");
    expect(tripStage({ status: "ON_SITE", atUnloading: false })).toBe("ON_SITE");
    expect(tripStage({ status: "ON_SITE", atUnloading: true })).toBe(
      "ON_SITE_UNLOADING",
    );
  });

  it("ignores the place for every other status", () => {
    expect(tripStage({ status: "LOADED", atUnloading: true })).toBe("LOADED");
  });

  it("round-trips every stage through the API fields", () => {
    for (const s of TRIP_STAGES) expect(tripStage(stageFields(s))).toBe(s);
  });

  it("a trip at unloading is ahead of one just loaded", () => {
    const trips = [
      { id: "loaded", status: "LOADED", createdAt: "2026-01-01" },
      { id: "at", status: "ON_SITE", atUnloading: true, createdAt: "2026-01-02" },
    ];
    expect(currentTrip(trips)?.id).toBe("at");
  });
});
