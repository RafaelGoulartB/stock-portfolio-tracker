import { describe, expect, it } from "vitest";
import {
  defaultExecutionCost,
  executionPrice,
  usdBrlExecutionRate,
} from "./fx-execution";

describe("usdBrlExecutionRate", () => {
  it("replaces both assumptions when an all-in cost is known", () => {
    expect(defaultExecutionCost()).toBe("0.02616500");
    expect(usdBrlExecutionRate("5", "0.004")).toBe("5.02000000");
    expect(usdBrlExecutionRate("5", "0")).toBe("5.00000000");
    expect(() => usdBrlExecutionRate("5", "-0.001")).toThrow(RangeError);
    expect(executionPrice("99.9999", "USD", "BRL", "5", "0.004").price).toBe(
      "501.99949800",
    );
    expect(executionPrice("100", "BRL", "USD", "5", "0.01").price).toBe(
      "20.00000000",
    );
    expect(executionPrice("100", "USD", "USD", "5", "0.01").price).toBe(
      "100.00000000",
    );
    expect(executionPrice("100", "USD", "BRL", null, "0")).toEqual({
      price: null,
      fxApplied: false,
    });
  });
  it("applies the default spread and tax assumptions on top of spot", () => {
    // 5 * 1.015 * 1.011 = 5.130825
    expect(usdBrlExecutionRate("5")).toBe("5.13082500");
  });
});

describe("executionPrice", () => {
  it("leaves a same-currency price untouched", () => {
    expect(executionPrice("33.50", "BRL", "BRL", "5")).toEqual({
      price: "33.50000000",
      fxApplied: false,
    });
  });

  it("prices a USD asset in BRL at the VET rate", () => {
    expect(executionPrice("100", "USD", "BRL", "5")).toEqual({
      price: "513.08250000",
      fxApplied: true,
    });
  });

  it("converts a BRL asset into USD at spot, without the VET", () => {
    expect(executionPrice("500", "BRL", "USD", "5")).toEqual({
      price: "100.00000000",
      fxApplied: false,
    });
  });

  it("keeps the fraction of a cent, because units multiply it", () => {
    // 1.02 / 5 = 0.204; at 0.20 a thousand dollars would overspend by 2%.
    expect(executionPrice("1.02", "BRL", "USD", "5").price).toBe("0.20400000");
  });

  it("stays null without a price or a rate", () => {
    expect(executionPrice(null, "USD", "BRL", "5")).toEqual({
      price: null,
      fxApplied: false,
    });
    expect(executionPrice("100", "USD", "BRL", null)).toEqual({
      price: null,
      fxApplied: false,
    });
  });
});
