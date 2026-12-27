import { describe, expect, it } from "vitest";
import {
  type AllocationData,
  buildContributionPlan,
  cashAboveTarget,
  hasAssignedTargets,
  includedTickers,
  onHoldRows,
  type PlanOptions,
  pauseKey,
  readCashChoice,
  withExecutionCost,
} from "./use-contribution-plan";

const pause = { reason: "deep-fall", change: "-0.6" } as const;
const asset = (ticker: string, overrides: Record<string, unknown> = {}) => ({
  ticker,
  assetClass: "stock_br",
  currency: "BRL",
  targetWeight: "0.5",
  marketValue: "0",
  marketPrice: "10",
  executionPrice: "10",
  executionFxApplied: false,
  hasPosition: false,
  plan: { pause, status: "below", fill: "0" },
  ...overrides,
});
const data = (
  rows: ReturnType<typeof asset>[],
  overrides: Record<string, unknown> = {},
) =>
  ({
    rows: [
      ...rows,
      asset("CASH", {
        assetClass: "cash",
        marketValue: "100",
        targetWeight: null,
      }),
    ],
    summary: { displayCurrency: "BRL", totalMarketValue: "1000" },
    fx: { usdBrlRate: "5" },
    ...overrides,
  }) as unknown as AllocationData;
const options = (overrides: Partial<PlanOptions> = {}): PlanOptions => ({
  amount: "300",
  maxOrders: 5,
  ignoreCash: false,
  included: new Set(),
  ...overrides,
});
const tickers = (rows: { ticker: string }[]) => rows.map((row) => row.ticker);

describe("onHoldRows", () => {
  it("asks about each paused asset on its own merit", () => {
    // R$ 300 buys either one alone; together one would hide the other.
    const book = data([asset("A"), asset("B")]);

    expect(tickers(onHoldRows(book, options()))).toEqual(["A", "B"]);
  });

  it("does not ask about what this amount would not buy", () => {
    const book = data([
      asset("A", { plan: { pause: null, status: "below", fill: "0" } }),
      asset("B", {
        marketValue: "9000",
        hasPosition: true,
        plan: { pause, status: "above", fill: "2" },
      }),
    ]);

    expect(onHoldRows(book, options())).toEqual([]);
    expect(
      tickers(onHoldRows(book, options({ included: new Set(["B"]) }))),
    ).toEqual(["B"]);
  });
});

describe("one-time pause review", () => {
  it("only applies to the examined pause and effective target", () => {
    const [row] = data([asset("A")]).rows;
    if (!row) throw new Error("Expected a paused asset");
    const review = { key: pauseKey(row), note: "Lower debt, still no growth" };
    const reviews = new Map([["A", review]]);
    expect(includedTickers([row], reviews)).toEqual(new Set(["A"]));
    for (const updated of [
      { ...row, targetWeight: "0.4" },
      { ...row, marketPrice: "11" },
      { ...row, executionPrice: "11" },
      {
        ...row,
        quoteObservation: {
          source: "manual",
          asOf: null,
          stale: false,
        } as const,
      },
      { ...row, plan: { ...row.plan, target: "0.4" } },
      { ...row, plan: { ...row.plan, pause: null } },
      { ...row, plan: { ...row.plan, pause: { ...pause, change: "-0.7" } } },
    ])
      expect(includedTickers([updated], reviews).size).toBe(0);
    expect(
      includedTickers([row], new Map([["A", { ...review, note: "   " }]])).size,
    ).toBe(0);
  });

  it("never lets a reviewed exception override a full class", () => {
    const book = data([
      asset("A", { targetWeight: "0.1" }),
      asset("B", {
        hasPosition: true,
        marketValue: "900",
        targetWeight: "0.2",
        plan: { pause: null },
      }),
      asset("C", {
        assetClass: "etf",
        targetWeight: "0.7",
        plan: { pause: null },
      }),
    ]);
    const plan = buildContributionPlan(
      book,
      options({ included: new Set(["A"]) }),
    );
    expect(tickers(plan.orders)).toEqual(["C"]);
    expect(plan.skipped).toContainEqual(
      expect.objectContaining({ ticker: "A", reason: "class-limit" }),
    );
  });
});

describe("binding purchase count", () => {
  it("shows the same residual cash in the stricter preview and pause review", () => {
    const book = data([
      asset("A", { plan: { pause: null }, targetWeight: "0.75" }),
      asset("B", { targetWeight: "0.25" }),
    ]);
    const flexible = options({ amount: "1000", maxOrders: 1 });
    expect(tickers(onHoldRows(book, flexible))).toEqual(["B"]);
    const strict = { ...flexible, enforceOrderLimit: true };
    expect(onHoldRows(book, strict)).toEqual([]);
    expect(
      buildContributionPlan(book, { ...strict, included: new Set(["B"]) }),
    ).toMatchObject({
      orders: [{ ticker: "A", amount: "750.00" }],
      cashTotal: "250.00",
      undeployed: "250.00",
    });
  });
});

describe("cash", () => {
  const free = { pause: null, status: "below", fill: "0", gap: "0.1" };
  const book = (gap: string) =>
    ({
      rows: [
        asset("A", {
          marketValue: "900",
          hasPosition: true,
          targetWeight: "0.8",
          plan: free,
        }),
        asset("CASH", {
          assetClass: "cash",
          marketValue: "100",
          hasPosition: true,
          targetWeight: "0.2",
          marketPrice: null,
          executionPrice: null,
          plan: { ...free, gap },
        }),
      ],
      summary: { displayCurrency: "BRL", totalMarketValue: "1000" },
      fx: { usdBrlRate: "5" },
    }) as unknown as AllocationData;
  const bought = (overrides: Partial<PlanOptions> = {}) =>
    buildContributionPlan(
      book("0.1"),
      options({ amount: "100", ...overrides }),
    ).orders.map((order) => [order.ticker, order.amount]);

  it("keeps an explicit 100% cash target usable", () => {
    const input = book("0.9");
    input.rows = input.rows.map((row) => ({
      ...row,
      targetWeight: row.ticker === "CASH" ? "1" : null,
    }));
    expect(hasAssignedTargets(input)).toBe(false);
    input.rows = input.rows.map((row) => ({
      ...row,
      targetWeight: row.targetWeight ?? "0",
    }));
    expect(hasAssignedTargets(input)).toBe(true);
    expect(buildContributionPlan(input, options()).cashTotal).toBe("300.00");
  });

  it("is bought like any asset while it is below its target", () => {
    expect(bought()).toEqual([["CASH", "100.00"]]);
  });

  it("is skipped only when the user leaves it out of this contribution", () => {
    expect(bought({ ignoreCash: true })).toEqual([]);
  });

  it("knows how much of it is above the target", () => {
    expect(cashAboveTarget(book("0.1"))).toBeNull();
    const input = book("-0.05");
    input.rows = input.rows.map((row) => ({
      ...row,
      marketValue: row.ticker === "CASH" ? "250" : "750",
    }));
    expect(cashAboveTarget(input)).toBe("50.00");
    input.cashBalanceBrl = "249.999";
    expect(cashAboveTarget(input)).toBe("49.99");
    input.rows = input.rows.map((row) =>
      row.ticker === "CASH" ? row : { ...row, marketValue: null },
    );
    expect(cashAboveTarget(input)).toBeNull();
  });

  it("never authorizes an empty or malformed reuse limit in either mode", () => {
    const input = book("-0.3");
    expect(readCashChoice(input, null)).toEqual({ issue: null });
    for (const mode of ["use", "keep"] as const) {
      expect(readCashChoice(input, { mode, text: " " })).toEqual({
        issue: "empty",
      });
      for (const text of ["-5", "0", "US$ 12", "1,2345", "1.00,00", "1e3"])
        expect(readCashChoice(input, { mode, text })).toEqual({
          issue: "invalid",
        });
    }
  });

  it("resolves a minimum cash balance and a spending cap with different meanings", () => {
    const input = book("-0.3");
    input.cashBalanceBrl = "500.00000000";
    input.rows = input.rows.map((row) => ({ ...row, marketValue: "500" }));
    const text = "R$ 100,01";
    const cap = readCashChoice(input, { mode: "use", text });
    const keep = readCashChoice(input, { mode: "keep", text });
    expect(cap).toEqual({ reuseCash: "100.01", issue: null });
    expect(keep).toEqual({ reuseCash: "399.99", issue: null });
    const forecast = (mode: "keep" | "use", text: string) =>
      buildContributionPlan(
        input,
        options({
          amount: "100",
          reuseCash: readCashChoice(input, { mode, text }).reuseCash,
        }),
      );
    expect(forecast("keep", "350,01")).toMatchObject({
      cashUsed: "140.00",
      cashAfter: "360.00",
    });
    expect(forecast("keep", text)).toMatchObject({
      cashUsed: "280.00",
      cashAfter: "220.00",
    });
    expect(forecast("use", text)).toMatchObject({
      cashUsed: "100.00",
      cashAfter: "400.00",
    });
    input.summary.displayCurrency = "USD";
    input.cashBalanceBrl = "2499.99";
    expect(readCashChoice(input, { mode: "keep", text: "$500" })).toEqual({
      issue: { maximum: "499.99" },
    });
    expect(readCashChoice(input, { mode: "keep", text: "$400" })).toEqual({
      reuseCash: "99.99",
      issue: null,
    });
    input.fx.usdBrlRate = null;
    expect(forecast("keep", "$400").cashUsed).toBe("0.00");
  });

  it("offers only post-deposit surplus and uses it by explicit request", () => {
    const input = book("-0.3");
    input.cashBalanceBrl = "500.00000000";
    input.rows = input.rows.map((row) => ({ ...row, marketValue: "500" }));
    const simulate = (overrides: Partial<PlanOptions>) =>
      buildContributionPlan(input, options({ amount: "100", ...overrides }));
    expect(simulate({})).toMatchObject({
      cashAvailable: "280.00",
      cashUsed: "0.00",
    });
    expect(simulate({ reuseCash: "255" }).cashUsed).toBe("250.00");
    expect(simulate({ reuseCash: "280", ignoreCash: true }).cashUsed).toBe(
      "0.00",
    );
    input.summary.displayCurrency = "USD";
    input.cashBalanceBrl = "2499.99";
    expect(simulate({ reuseCash: "280" }).cashAvailable).toBe("279.99");
    input.fx.usdBrlRate = null;
    expect(simulate({ reuseCash: "280" }).cashUsed).toBe("0.00");
  });
});

describe("changing the cost of converting new money", () => {
  const overseas = asset("OVER", {
    targetWeight: "1",
    assetClass: "stock_us",
    currency: "USD",
    marketPrice: "100",
    executionFxApplied: true,
    executionPrice: "513.08250000",
    plan: { pause: null },
  });
  const original = data([overseas]);
  it("buys more with a lower rate, and leaves the book, the default and domestic prices alone", () => {
    const adjusted = withExecutionCost(original, "0.004");
    expect(adjusted.fx).toMatchObject({
      usdBrlRate: "5",
      executionUsdBrlRate: "5.02000000",
    });
    expect(adjusted.rows[0]?.executionPrice).toBe("502.00000000");
    expect(adjusted.rows[0]?.marketPrice).toBe("100");
    expect(adjusted.rows[1]).toBe(original.rows[1]);
    expect(adjusted.summary).toBe(original.summary);
    expect(original.rows[0]?.executionPrice).toBe("513.08250000");
    const plan = buildContributionPlan(adjusted, options({ amount: "502" }));
    expect(plan.orders[0]).toMatchObject({
      ticker: "OVER",
      amount: "502.00",
      units: "1.0000",
    });
    expect(plan.fxCost).toBe("2.00");
    expect(
      buildContributionPlan(
        withExecutionCost(original, "0"),
        options({ amount: "500" }),
      ).fxCost,
    ).toBe("0.00");
  });
  it("does not invent a conversion for a USD view or a missing rate", () => {
    const usd = data([overseas], { summary: { displayCurrency: "USD" } });
    const missing = data([overseas], { fx: { usdBrlRate: null } });
    expect(withExecutionCost(original, undefined)).toBe(original);
    expect(withExecutionCost(usd, "0.01")).toBe(usd);
    expect(withExecutionCost(missing, "0.02")).toBe(missing);
  });
  it("requires a new pause decision when the assumed execution price changes", () => {
    const book = data([{ ...overseas, plan: { ...overseas.plan, pause } }]);
    const [row] = book.rows;
    if (!row) throw new Error("Expected a USD target");
    const reviews = new Map([
      ["OVER", { key: pauseKey(row), note: "Checked the thesis" }],
    ]);
    expect(includedTickers(book.rows, reviews).size).toBe(1);
    expect(
      includedTickers(withExecutionCost(book, "0.004").rows, reviews).size,
    ).toBe(0);
  });
});
