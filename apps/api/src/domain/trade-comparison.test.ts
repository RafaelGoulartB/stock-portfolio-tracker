import { describe, expect, it } from "vitest";
import { type ContributionAsset, planContribution } from "./contribution";
import { compareTrade } from "./trade-comparison";

function row(
  ticker: string,
  marketValue: string,
  targetWeight: string | null,
  extra: Partial<ContributionAsset> = {},
): ContributionAsset {
  return {
    ticker,
    assetClass: "stock_br",
    currency: "BRL",
    marketValue,
    targetWeight,
    executionPrice: "50",
    spotPrice: "50",
    executionFxApplied: false,
    unitPlaces: 0,
    paused: false,
    byValue: false,
    ...extra,
  };
}
const cash = row("CASH", "200", "0.20", { byValue: true, assetClass: "cash" });
const assets = [
  row("A", "500", "0.5"),
  row("B", "300", "0.3", { assetClass: "etf" }),
  cash,
];
const base = { assets, ticker: "A", minOrder: "250", shock: "0.2" };
const buy = { side: "buy", amount: "1000" } as const;
const sell = { side: "sell", quantity: "4", heldQuantity: "10" } as const;
describe("compareTrade", () => {
  it("applies equal budgets and symmetric shocks, matching the monthly engine", () => {
    const result = compareTrade({ ...base, intent: buy });
    expect(result).toMatchObject({
      status: "ok",
      assetLimit: true,
      classLimit: true,
      target: "0.50000000",
      amount: "1000.00",
      units: "20.00000000",
      reference: {
        weight: "0.50000000",
        cash: "400.00",
        value: "1000.00",
        distance: "0.00000000",
        down: "1800.00",
        up: "2200.00",
      },
      proposed: {
        weight: "0.75000000",
        cash: "200.00",
        value: "1500.00",
        distance: "0.25000000",
        down: "1700.00",
        up: "2300.00",
      },
    });
    expect(assets[0].marketValue).toBe("500");
  });
  it("applies the pause only to the reference, preserving the class budget and partial lots", () => {
    const book = [
      row("A", "0", "0.5", { paused: true }),
      row("B", "800", "0.3"),
      cash,
    ];
    const result = compareTrade({
      ...base,
      assets: book,
      intent: { ...buy, amount: "212" },
    });
    expect(result).toMatchObject({
      assetLimit: false,
      classLimit: true,
      amount: "200.00",
      units: "4.00000000",
      proposed: { cash: "212.00", value: "200.00" },
      reference: { value: "0.00" },
    });
  });
  it("prices foreign shares at spot after charging execution FX, retaining cash for fractions", () => {
    const book = [
      row("A", "0", "0.5", {
        assetClass: "stock_us",
        currency: "USD",
        unitPlaces: 4,
        executionPrice: "125",
        executionFxApplied: true,
        spotPrice: "100",
      }),
      assets[1],
      cash,
    ];
    const reference = planContribution({
      assets: book,
      minOrder: "250",
      maxOrders: 5,
      amount: buy.amount,
    });
    const result = compareTrade({ ...base, assets: book, intent: buy });
    expect(result).toMatchObject({
      amount: "1000.00",
      proposed: {
        fxCost: "200.00",
        value: "800.00",
        down: "1140.00",
        up: "1460.00",
      },
      reference: {
        distance: reference.distanceAfter,
        fxCost: reference.fxCost,
      },
    });
  });
  it("compares with holding all new money in cash when targets have never been assigned", () => {
    const result = compareTrade({
      ...base,
      assets: [row("A", "500", null), { ...cash, targetWeight: "1" }],
      intent: buy,
    });
    expect(result).toMatchObject({
      hasTargets: false,
      target: null,
      reference: { cash: "1200.00", distance: null },
      proposed: { cash: "200.00", distance: null },
    });
  });
  it("moves proceeds into cash once and leaves the rest exposed to both outcomes", () => {
    expect(compareTrade({ ...base, intent: sell })).toMatchObject({
      status: "ok",
      amount: "200.00",
      reference: { cash: "200.00", down: "900.00", up: "1100.00" },
      proposed: {
        value: "300.00",
        cash: "400.00",
        down: "940.00",
        up: "1060.00",
        weight: "0.30000000",
        distance: "0.20000000",
      },
    });
  });
  it("preserves cents on full liquidation of a fractional legacy lot", () => {
    const result = compareTrade({
      ...base,
      assets: [row("A", "500.01", "0.5"), assets[1], cash],
      intent: { side: "sell", quantity: "9.998", heldQuantity: "9.998" },
    });
    expect(result).toMatchObject({
      amount: "500.01",
      proposed: {
        cash: "700.01",
        value: "0.00",
        up: "1000.01",
        down: "1000.01",
      },
    });
  });
  it("leaves incomplete portfolios and impossible trades unmodeled", () => {
    for (const quantity of ["0", "11", "0.5"])
      expect(
        compareTrade({ ...base, intent: { ...sell, quantity } }).status,
      ).toBe("invalid-quantity");
    expect(
      compareTrade({ ...base, intent: { ...buy, amount: "49.99" } }).status,
    ).toBe("lot");
    expect(
      compareTrade({ ...base, intent: { ...buy, amount: "50.001" } }).status,
    ).toBe("invalid-amount");
    expect(compareTrade({ ...base, intent: buy, shock: "1.01" }).status).toBe(
      "invalid-shock",
    );
    expect(
      compareTrade({
        ...base,
        intent: sell,
        assets: [...assets, row("Z", "0", null, { marketValue: null })],
      }).status,
    ).toBe("missing-price");
    expect(
      compareTrade({
        ...base,
        intent: buy,
        assets: [{ ...assets[0], spotPrice: null }, cash],
      }).status,
    ).toBe("missing-price");
  });
});
