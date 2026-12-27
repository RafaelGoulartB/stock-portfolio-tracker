import {
  nextAllocationMarkColor,
  type ValuedPosition,
} from "@portifolio-tracker/shared";
import { describe, expect, it } from "vitest";
import {
  type AllocationAssetMeta,
  buildAllocationRows,
  discountFromFairValue,
  lastContributions,
  latestFairValue,
  manualPriceFromMarketValue,
  overlayFairValueOnCloses,
  summarizeAllocation,
} from "./allocation";
import type { ConsolidationInput } from "./positions";

const TODAY = "2026-09-06";

function position(overrides: Partial<ValuedPosition> = {}): ValuedPosition {
  return {
    ticker: "DLO",
    assetClass: "stock_us",
    currency: "USD",
    quantity: "50.00000000",
    averagePrice: "10.00",
    investedCost: "500.00",
    realizedPnl: "0.00",
    transactionCount: 1,
    lastTradedAt: "2026-01-10",
    displayCurrency: "BRL",
    convertedAveragePrice: "50.00",
    convertedInvestedCost: "2500.00",
    convertedRealizedPnl: "0.00",
    tradesMissingFx: 0,
    marketPrice: "76.45",
    marketValue: "3822.50",
    convertedMarketValue: "3000.00",
    unrealizedPnl: "100.00",
    convertedUnrealizedPnl: "500.00",
    convertedFxPnl: null,
    unrealizedPnlPercent: "0.200000",
    convertedUnrealizedPnlPercent: "0.200000",
    weight: "0.01460000",
    quoteAsOf: "2026-09-04",
    quoteMissing: false,
    ...overrides,
  };
}

function asset(
  overrides: Partial<AllocationAssetMeta> = {},
): AllocationAssetMeta {
  return {
    ticker: "DLO",
    assetClass: "stock_us",
    currency: "USD",
    targetWeight: "0.015",
    valuationRef: "1Q26",
    manualPrice: null,
    markColor: null,
    sortOrder: 1,
    ...overrides,
  };
}

function trade(
  overrides: Partial<ConsolidationInput> = {},
): ConsolidationInput {
  return {
    ticker: "DLO",
    assetClass: "stock_us",
    currency: "USD",
    side: "buy",
    quantity: "10",
    price: "10",
    fees: "0",
    tradedAt: "2026-01-10",
    createdAt: new Date("2026-01-10T12:00:00Z"),
    ...overrides,
  };
}

describe("discountFromFairValue", () => {
  it("returns the signed gap of market price to fair value", () => {
    expect(discountFromFairValue("100", "76.45")).toBe("0.23550000");
    expect(discountFromFairValue("100", "164.49")).toBe("-0.64490000");
  });

  it("stays null without a fair value or a market price", () => {
    expect(discountFromFairValue(null, "12")).toBeNull();
    expect(discountFromFairValue("100", null)).toBeNull();
  });
});

describe("latestFairValue", () => {
  it("picks the newest quarter that carries a fair value", () => {
    expect(
      latestFairValue([
        { period: "2025Q4", fairValue: "90", fairValueRef: null },
        {
          period: "2026Q1",
          fairValue: "100",
          fairValueRef: "https://example.com/dlo",
        },
        { period: "2026Q2", fairValue: null, fairValueRef: null },
      ]),
    ).toEqual({
      fairValue: "100",
      period: "2026Q1",
      fairValueRef: "https://example.com/dlo",
    });
  });

  it("returns null when no quarter has a fair value", () => {
    expect(
      latestFairValue([
        { period: "2026Q1", fairValue: null, fairValueRef: null },
      ]),
    ).toBeNull();
  });
});

describe("overlayFairValueOnCloses", () => {
  it("carries a quarterly fair value from the quarter end onward", () => {
    const points = overlayFairValueOnCloses(
      [
        { asOf: "2026-03-30", close: "38" },
        { asOf: "2026-03-31", close: "40" },
        { asOf: "2026-06-15", close: "42" },
        { asOf: "2026-06-30", close: "36" },
      ],
      [
        { period: "2026Q1", fairValue: "50" },
        { period: "2026Q2", fairValue: "55" },
      ],
    );

    expect(points.map((point) => point.fairValue)).toEqual([
      null,
      "50",
      "50",
      "55",
    ]);
  });
});

describe("lastContributions", () => {
  it("keeps the newest buy per ticker and ignores sells", () => {
    const result = lastContributions([
      trade({ tradedAt: "2026-01-10" }),
      trade({ tradedAt: "2026-04-02" }),
      trade({ tradedAt: "2026-08-30", side: "sell" }),
      trade({ ticker: "VOO", tradedAt: "2026-02-15" }),
    ]);

    expect(result.get("DLO")).toBe("2026-04-02");
    expect(result.get("VOO")).toBe("2026-02-15");
  });
});

describe("buildAllocationRows", () => {
  it("carries the actual price sources for held and watch-only tickers", () => {
    const held = { source: "yahoo", asOf: "2026-09-04", stale: true } as const;
    const watched = { source: "manual", asOf: null, stale: false } as const;
    const rows = buildAllocationRows({
      positions: [position()],
      heldQuotes: new Map([
        [
          "DLO",
          { ticker: "DLO", price: "76.45", asOf: held.asOf, observation: held },
        ],
      ]),
      assets: [
        asset(),
        asset({ ticker: "NEW" }),
        asset({ ticker: "UNPRICED" }),
      ],
      watchQuotes: new Map([
        ["NEW", { price: "3", currency: "USD", observation: watched }],
      ]),
      manualValuedTickers: new Set(["NEW"]),
      reviews: [],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      usdBrlRate: "5",
      today: TODAY,
    });
    expect(rows.find((row) => row.ticker === "DLO")?.quoteObservation).toEqual(
      held,
    );
    expect(rows.find((row) => row.ticker === "NEW")?.quoteObservation).toEqual(
      watched,
    );
    expect(
      rows.find((row) => row.ticker === "UNPRICED")?.quoteObservation,
    ).toBeUndefined();
  });

  it("joins position, metadata and reviews into a planned row", () => {
    const [row] = buildAllocationRows({
      positions: [position()],
      assets: [asset()],
      reviews: [
        {
          ticker: "DLO",
          period: "2026Q1",
          grade: "8",
          notes: "Take rate up",
          fairValue: "100",
          fairValueRef: "https://example.com/dlo",
          watchNext: true,
        },
        {
          ticker: "DLO",
          period: "2025Q4",
          grade: "8",
          notes: null,
          fairValue: "90",
          fairValueRef: null,
          watchNext: false,
        },
      ],
      lastContributionByTicker: new Map([["DLO", "2026-01-10"]]),
      displayCurrency: "BRL",
      today: TODAY,
    });

    expect(row).toMatchObject({
      ticker: "DLO",
      tracked: true,
      hasPosition: true,
      currentWeight: "0.01460000",
      targetWeight: "0.015",
      fairValue: "100",
      fairValuePeriod: "2026Q1",
      fairValueRef: "https://example.com/dlo",
      discount: "0.23550000",
      averageGrade: "8.00",
      gradedQuarters: 2,
      lastContributionAt: "2026-01-10",
      valuationRef: "1Q26",
      marketValue: "3000.00",
    });
    // The only asset of the plan is, by definition, the whole invested book.
    expect(row?.plan).toMatchObject({
      status: "on-plan",
      weight: "1.00000000",
      target: "1.00000000",
      fill: "1.00000000",
      pause: null,
    });
    expect(row?.valueSource).toBe("quote");
    expect(row?.manualPrice).toBeNull();
    expect(row?.reviews).toEqual([
      {
        period: "2025Q4",
        grade: "8",
        notes: null,
        fairValue: "90",
        fairValueRef: null,
        watchNext: false,
      },
      {
        period: "2026Q1",
        grade: "8",
        notes: "Take rate up",
        fairValue: "100",
        fairValueRef: "https://example.com/dlo",
        watchNext: true,
      },
    ]);
    expect(row?.executionFxApplied).toBe(false);
    expect(row?.reviews.map((review) => review.period)).toEqual([
      "2025Q4",
      "2026Q1",
    ]);
  });

  it("carries the native open result, its ratio and the combined total", () => {
    const [row] = buildAllocationRows({
      positions: [position({ realizedPnl: "40.00" })],
      assets: [asset()],
      reviews: [],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      today: TODAY,
    });

    // Open result and its ratio come straight from the valued position; the
    // total sums realized and open in the native currency (100 + 40).
    expect(row?.unrealizedPnl).toBe("100.00");
    expect(row?.unrealizedPnlPercent).toBe("0.200000");
    expect(row?.totalResult).toBe("140.00");
  });

  it("falls back to realized-only total when there is no open lot", () => {
    const [row] = buildAllocationRows({
      positions: [],
      assets: [asset({ ticker: "CAVA", targetWeight: null })],
      reviews: [],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      today: TODAY,
    });

    expect(row?.unrealizedPnl).toBeNull();
    expect(row?.unrealizedPnlPercent).toBeNull();
    expect(row?.totalResult).toBe("0.00");
  });

  it("lists watch-only assets with no position", () => {
    const rows = buildAllocationRows({
      positions: [],
      assets: [asset({ ticker: "CAVA", targetWeight: null })],
      reviews: [],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      today: TODAY,
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ticker: "CAVA",
      hasPosition: false,
      quantity: "0",
      marketValue: null,
      currentWeight: "0.00000000",
      discount: null,
      fairValue: null,
    });
    expect(rows[0]?.plan).toMatchObject({ status: "no-target", fill: null });
  });

  it("gives cash whatever the other targets leave free", () => {
    const build = (petr: string) =>
      buildAllocationRows({
        positions: [
          position({ ticker: "PETR4", convertedMarketValue: "7000.00" }),
          position({
            ticker: "CASH",
            assetClass: "cash",
            currency: "BRL",
            marketValue: "1000.00",
            convertedMarketValue: "1000.00",
            weight: "0.125",
          }),
        ],
        assets: [
          asset({ ticker: "PETR4", targetWeight: petr }),
          asset({ ticker: "CAVA", targetWeight: "0.25" }),
        ],
        reviews: [],
        lastContributionByTicker: new Map(),
        displayCurrency: "BRL",
        today: TODAY,
      });
    const find = (rows: ReturnType<typeof build>, ticker: string) =>
      rows.find((row) => row.ticker === ticker);
    const rows = build("0.5");

    expect(find(rows, "CASH")).toMatchObject({
      assetClass: "cash",
      tracked: true,
      hasPosition: true,
      targetWeight: "0.25000000",
      plan: {
        status: "below",
        weight: "0.12500000",
        target: "0.25000000",
        fill: "0.50000000",
        pause: null,
      },
      valueSource: "manual",
      sortOrder: -1,
    });
    // The other weights divide the whole portfolio, cash included.
    expect(find(rows, "PETR4")?.plan).toMatchObject({
      weight: "0.87500000",
      target: "0.50000000",
    });
    // Nothing left to give: cash wants none, and is never "oversized".
    expect(find(build("0.9"), "CASH")?.targetWeight).toBe("0.00000000");
    expect(find(build("0.73"), "CASH")?.plan.status).toBe("above");
  });

  it("puts new money on hold after a price halves in a year", () => {
    const build = (yearAgo: string | null) =>
      buildAllocationRows({
        positions: [position()],
        assets: [asset()],
        reviews: [],
        lastContributionByTicker: new Map(),
        displayCurrency: "BRL",
        today: TODAY,
        yearAgoPrices: new Map(yearAgo === null ? [] : [["DLO", yearAgo]]),
      })[0]?.plan;

    // The fixture trades at 76.45.
    expect(build("160")).toMatchObject({
      pause: { reason: "deep-fall", change: "-0.52218750" },
      yearChange: "-0.52218750",
    });
    expect(build(null)).toMatchObject({ pause: null, yearChange: null });
  });

  it("drops closed positions but keeps the ones still tracked", () => {
    const rows = buildAllocationRows({
      positions: [
        position({ ticker: "OSCR", quantity: "0", weight: null }),
        position({ ticker: "MU", quantity: "0", weight: null }),
      ],
      assets: [asset({ ticker: "MU" })],
      reviews: [],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      today: TODAY,
    });

    expect(rows.map((row) => row.ticker)).toEqual(["MU"]);
    expect(rows[0]?.hasPosition).toBe(false);
  });

  it("treats an unquoted position as weightless and flags the gap", () => {
    const [row] = buildAllocationRows({
      positions: [
        position({
          marketPrice: null,
          convertedMarketValue: null,
          weight: null,
          quoteMissing: true,
        }),
      ],
      assets: [asset()],
      reviews: [
        {
          ticker: "DLO",
          period: "2026Q1",
          grade: null,
          notes: null,
          fairValue: "100",
          fairValueRef: null,
          watchNext: false,
        },
      ],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      today: TODAY,
    });

    expect(row?.currentWeight).toBe("0.00000000");
    expect(row?.quoteMissing).toBe(true);
    expect(row?.valueSource).toBe("none");
    expect(row?.fairValue).toBe("100");
    expect(row?.discount).toBeNull();
    // The placeholder 0% weight must not read as an empty position.
    expect(row?.plan).toMatchObject({
      status: "no-price",
      weight: null,
      fill: null,
      gap: null,
    });
  });

  it("prices USD contribution units at the VET rate", () => {
    const [row] = buildAllocationRows({
      positions: [position()],
      assets: [asset()],
      reviews: [],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      usdBrlRate: "5",
      today: TODAY,
    });

    expect(row?.convertedMarketPrice).toBe("382.25");
    expect(row?.executionPrice).toBe("392.25157125");
    expect(row?.executionFxApplied).toBe(true);
  });

  it("marks a stored manual price as the value source", () => {
    const [row] = buildAllocationRows({
      positions: [
        position({
          ticker: "CDB-2027",
          assetClass: "fixed_income",
          currency: "BRL",
          marketPrice: "1.00",
          convertedMarketValue: "50000.00",
        }),
      ],
      assets: [
        asset({
          ticker: "CDB-2027",
          assetClass: "fixed_income",
          currency: "BRL",
          manualPrice: "1",
        }),
      ],
      reviews: [],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      manualValuedTickers: new Set(["CDB-2027"]),
      today: TODAY,
    });

    expect(row?.valueSource).toBe("manual");
    expect(row?.manualPrice).toBe("1");
  });

  it("sorts by the manual order and trails untracked tickers", () => {
    const rows = buildAllocationRows({
      positions: [
        position({ ticker: "AMZN" }),
        position({ ticker: "NFLX" }),
        position({ ticker: "VOO" }),
      ],
      assets: [
        asset({ ticker: "VOO", sortOrder: 2 }),
        asset({ ticker: "NFLX", sortOrder: 1 }),
      ],
      reviews: [],
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      today: TODAY,
    });

    expect(rows.map((row) => row.ticker)).toEqual(["NFLX", "VOO", "AMZN"]);
  });
});

describe("summarizeAllocation", () => {
  it("counts what is below the plan, on hold and oversized", () => {
    const rows = buildAllocationRows({
      positions: [
        position({ ticker: "DLO", convertedMarketValue: "1000.00" }),
        position({ ticker: "AUGO", convertedMarketValue: "8000.00" }),
        position({ ticker: "VOO", convertedMarketValue: "1000.00" }),
      ],
      assets: [
        asset({ ticker: "DLO", targetWeight: "0.03" }),
        asset({ ticker: "AUGO", targetWeight: "0.03" }),
        asset({ ticker: "VOO", targetWeight: "0.03" }),
        asset({ ticker: "CAVA", targetWeight: null }),
      ],
      reviews: [
        ["DLO", "100"],
        ["AUGO", "100"],
      ].map(([ticker = "", fairValue = ""]) => ({
        ticker,
        period: "2026Q1",
        grade: null,
        notes: null,
        fairValue,
        fairValueRef: null,
        watchNext: false,
      })),
      lastContributionByTicker: new Map(),
      displayCurrency: "BRL",
      today: TODAY,
      yearAgoPrices: new Map([["VOO", "200"]]),
    });

    expect(summarizeAllocation(rows, "BRL")).toMatchObject({
      displayCurrency: "BRL",
      investedAssets: 3,
      watchOnlyAssets: 1,
      belowPlan: 1,
      paused: 1,
      oversized: 1,
      totalTargetWeight: "0.09000000",
      totalMarketValue: "10000.00",
      averageDiscount: "0.23550000",
    });
  });
});

describe("manualPriceFromMarketValue", () => {
  it("divides a same-currency value by quantity", () => {
    expect(
      manualPriceFromMarketValue("10000.00", "100", "BRL", "BRL", null),
    ).toBe("100.00000000");
  });

  it("converts a BRL value into a USD price at the spot rate", () => {
    expect(manualPriceFromMarketValue("3000.00", "50", "BRL", "USD", "5")).toBe(
      "12.00000000",
    );
  });
});

describe("nextAllocationMarkColor", () => {
  it("cycles through every color and back to null", () => {
    expect(nextAllocationMarkColor(null)).toBe("blue");
    expect(nextAllocationMarkColor("blue")).toBe("yellow");
    expect(nextAllocationMarkColor("yellow")).toBe("red");
    expect(nextAllocationMarkColor("red")).toBe("orange");
    expect(nextAllocationMarkColor("orange")).toBe("green");
    expect(nextAllocationMarkColor("green")).toBeNull();
  });
});
