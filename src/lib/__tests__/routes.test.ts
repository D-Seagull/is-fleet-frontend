import { describe, expect, it } from "vitest";
import { AUTH_ROUTES, isRecoveryRoute } from "../routes";

describe("isRecoveryRoute", () => {
  it("covers the forgot / reset pages (signed-in visitors stay on them)", () => {
    expect(isRecoveryRoute("/forgot-password")).toBe(true);
    expect(isRecoveryRoute("/reset-password")).toBe(true);
  });

  it("does not cover login / register / the app", () => {
    expect(isRecoveryRoute("/login")).toBe(false);
    expect(isRecoveryRoute("/register")).toBe(false);
    expect(isRecoveryRoute("/trucks")).toBe(false);
    expect(isRecoveryRoute("/reset-password-x")).toBe(false);
  });

  it("recovery pages stay reachable signed out", () => {
    expect(AUTH_ROUTES).toContain("/forgot-password");
    expect(AUTH_ROUTES).toContain("/reset-password");
  });
});
