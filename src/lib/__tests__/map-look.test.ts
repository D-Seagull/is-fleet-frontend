import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LOOK, loadLook, saveLook } from "@/lib/map-look";

describe("map look", () => {
  let kept: string | null = null;
  beforeEach(() => {
    kept = null;
    vi.stubGlobal("localStorage", { getItem: () => kept, setItem: (_: string, v: string) => (kept = v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("remembers the choice", () => {
    expect(loadLook()).toEqual(DEFAULT_LOOK);
    saveLook({ view: "truck", signs: false, traffic: true });
    expect(loadLook()).toEqual({ view: "truck", signs: false, traffic: true });
  });

  it.each(["{", "null", '{"view":"night"}', '{"view":"moon","signs":1}'])("starts over from a broken one: %s", (text) => {
    kept = text;
    expect(loadLook()).toEqual(DEFAULT_LOOK);
  });
});
