import { describe, expect, it } from "vitest";
import { financePayload, financeToForm, hasFinance, margin } from "../trip-finance";

describe("trip finance — sale price", () => {
  it("works out the margin only when both prices are set", () => {
    expect(margin({ freightRate: 1000, salePrice: 1250.5 })).toBe(250.5);
    expect(margin({ freightRate: 1300, salePrice: 1250 })).toBe(-50);
    expect(margin({ freightRate: 1000, salePrice: null })).toBeNull();
    expect(margin({ freightRate: null, salePrice: 1000 })).toBeNull();
  });

  it("round-trips the sale price through the form", () => {
    const form = financeToForm({ freightRate: 1000, currency: "EUR", loadedKm: null, emptyKm: null, tolls: null, salePrice: 1250 });
    expect(form.salePrice).toBe("1250");
    expect(financePayload({ ...form, salePrice: "1 300,50" }).salePrice).toBe(1300.5);
    expect(hasFinance({ ...financeToForm(null), salePrice: "900" })).toBe(true);
  });
});
