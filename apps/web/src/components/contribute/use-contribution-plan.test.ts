import { describe, expect, it } from "vitest";
import {
  type AllocationData,
  onHoldRows,
  type PlanOptions,
  reserveMissing,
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
    reserve: null,
    summary: { displayCurrency: "BRL", totalMarketValue: "1000" },
    fx: { usdBrlRate: "5" },
    ...overrides,
  }) as unknown as AllocationData;
const options = (overrides: Partial<PlanOptions> = {}): PlanOptions => ({
  amount: "300",
  maxOrders: 5,
  reserveShare: "0.3",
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

describe("reserveMissing", () => {
  it("counts the contribution that makes a percentage goal grow", () => {
    const book = data([], {
      reserve: { kind: "percent", goal: "100.00", share: "0.10000000" },
    });

    expect(reserveMissing(book, "0")).toBe("0.00");
    expect(reserveMissing(book, "1000")).toBe("100.00");
    expect(reserveMissing(data([]), "1000")).toBe("0.00");
  });
});
