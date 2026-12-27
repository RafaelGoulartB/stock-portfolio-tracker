import { describe, expect, it } from "vitest";
import { toDecimal } from "../lib/decimal";
import {
  buildPerformanceHistory,
  createSeriesLookup,
  liveFixedIncome,
  moneyWeightedReturn,
  type PerformanceBuildInput,
  performancePeriod,
  performanceSnapshots,
  withLiveBalances,
} from "./performance";
import { type ConsolidationInput, tradeCashTotal } from "./positions";

let sequence = 0;

function tx(
  partial: Partial<ConsolidationInput> & Pick<ConsolidationInput, "side">,
): ConsolidationInput {
  sequence += 1;

  return {
    ticker: "ACME",
    assetClass: "stock_br",
    currency: "BRL",
    quantity: "100",
    price: "10",
    fees: "0",
    tradedAt: "2026-01-15",
    createdAt: new Date(Date.UTC(2026, 0, 15, 0, 0, sequence)),
    ...partial,
  };
}

/** Noon UTC keeps the API timezone on the same calendar day. */
function at(day: string): Date {
  return new Date(`${day}T15:00:00.000Z`);
}

function build(
  transactions: ConsolidationInput[],
  prices: Record<string, Record<string, string>>,
  options: Partial<PerformanceBuildInput> & {
    months?: number;
    now?: string;
  } = {},
) {
  const { months = 2, now = "2026-03-31", ...overrides } = options;

  return buildPerformanceHistory({
    transactions,
    snapshots: performanceSnapshots(months, at(now)),
    displayCurrency: "BRL",
    priceAt: (ticker, day) => prices[ticker]?.[day] ?? null,
    rateAt: () => "5",
    ...overrides,
  });
}

describe("performanceSnapshots", () => {
  it("ends today and prepends one baseline month-end", () => {
    const snapshots = performanceSnapshots(2, at("2026-03-15"));

    expect(snapshots).toEqual([
      { key: "2026-01", asOf: "2026-01-31", baseline: true },
      { key: "2026-02", asOf: "2026-02-28", baseline: false },
      { key: "2026-03", asOf: "2026-03-15", baseline: false },
    ]);
  });

  it("walks across year boundaries", () => {
    const keys = performanceSnapshots(3, at("2026-02-10")).map(
      (snapshot) => snapshot.asOf,
    );

    expect(keys).toEqual([
      "2025-11-30",
      "2025-12-31",
      "2026-01-31",
      "2026-02-10",
    ]);
  });
});

describe("performance after a bulk opening balance", () => {
  const now = at("2026-03-15");
  const opening = [
    tx({ ticker: "XYZ", side: "buy", tradedAt: "2026-02-01" }),
    tx({
      ticker: "LCI",
      assetClass: "fixed_income",
      side: "buy",
      tradedAt: "2025-12-03",
    }),
    tx({ side: "buy", ticker: "A" }),
    tx({ side: "buy", ticker: "B" }),
    tx({ side: "buy", ticker: "A" }),
  ];

  it("offers only closed months in the window and counts first-day tickers once", () => {
    const period = performancePeriod(opening, 6, "2026-01", now);
    expect(period?.measurement).toEqual({
      firstDay: "2026-01-15",
      firstDayAssets: 2,
      baselineAsOf: "2026-01-31",
      windowBaseline: "2025-09-30",
      closingMonths: ["2026-01", "2026-02"],
    });
    expect(period?.snapshots).toEqual(performanceSnapshots(2, now));
    expect(performancePeriod(opening, 6, undefined, now)?.snapshots).toEqual(
      performanceSnapshots(6, now),
    );
    for (const invalid of ["2025-12", "2026-03", "2026-04"])
      expect(performancePeriod(opening, 6, invalid, now)).toBeNull();
    expect(
      performancePeriod([], 6, undefined, now)?.measurement.firstDay,
    ).toBeNull();
    expect(
      performancePeriod(
        [tx({ side: "buy", tradedAt: "2026-03-12" })],
        6,
        undefined,
        now,
      )?.measurement.closingMonths,
    ).toEqual([]);
  });

  it("keeps the original cost but measures only price changes since the chosen close", () => {
    const entries = [tx({ side: "buy", price: "3" })];
    const prices = {
      ACME: { "2026-01-31": "10", "2026-02-28": "11", "2026-03-15": "12" },
    };
    const measured = performancePeriod(entries, 6, "2026-01", now);
    if (!measured) throw new Error("Missing period");
    const result = build(entries, prices, { snapshots: measured.snapshots });
    expect(result.opening).toMatchObject({
      key: "2026-01",
      marketValue: "1000.00",
      investedCost: "300.00",
      unrealizedPnl: "700.00",
      openPositions: 1,
      byAssetClass: [{ marketValue: "1000.00" }],
    });
    expect(result.opening).not.toHaveProperty("netFlow");
    expect(result.summary).toMatchObject({
      currentValue: "1200.00",
      investedCost: "300.00",
      netInvested: "0.00",
      unrealizedPnl: "900.00",
      windowResult: "200.00",
      cumulativeReturn: "0.200000",
      months: 2,
    });
    expect(result.months.map((m) => m.key)).toEqual(["2026-02", "2026-03"]);
    expect(result.years[0]?.result).toBe("200.00");
  });
});

describe("createSeriesLookup", () => {
  const lookup = createSeriesLookup([
    { asOf: "2026-01-30", close: "9" },
    { asOf: "2026-02-27", close: "11" },
  ]);

  it("carries the last close forward over weekends and holidays", () => {
    expect(lookup("2026-01-31")?.close).toBe("9");
    expect(lookup("2026-02-28")?.close).toBe("11");
  });

  it("has no value before the series starts", () => {
    expect(lookup("2026-01-29")).toBeNull();
  });
});

describe("buildPerformanceHistory", () => {
  const holding = [tx({ side: "buy", quantity: "100", price: "10" })];
  const prices = {
    ACME: {
      "2026-01-31": "10",
      "2026-02-28": "11",
      "2026-03-31": "12",
    },
  };

  it("compounds monthly returns into the window return", () => {
    const history = build(holding, prices);

    expect(history.months.map((month) => month.monthlyReturn)).toEqual([
      "0.100000",
      "0.090909",
    ]);
    expect(history.months.map((month) => month.marketValue)).toEqual([
      "1100.00",
      "1200.00",
    ]);
    expect(history.summary.cumulativeReturn).toBe("0.200000");
    expect(history.summary.monthsWithReturn).toBe(2);
    expect(history.summary.positiveMonths).toBe(2);
  });

  it("weights a mid-month contribution by the days it was invested", () => {
    const history = build(
      [
        tx({ side: "buy", quantity: "100", price: "10" }),
        tx({
          side: "buy",
          quantity: "100",
          price: "11",
          tradedAt: "2026-02-14",
        }),
      ],
      { ACME: { "2026-01-31": "10", "2026-02-28": "12", "2026-03-31": "12" } },
      { months: 1, now: "2026-02-28" },
    );
    const [february] = history.months;

    // Gain 2400 - 1000 - 1100 = 300 over a base of 1000 + 1100 * 0.5.
    expect(february.netFlow).toBe("1100.00");
    expect(february.marketValue).toBe("2400.00");
    expect(february.monthlyReturn).toBe("0.193548");
  });

  it("states each month's result in money, net of contributions", () => {
    const history = build(
      [
        tx({ side: "buy", quantity: "100", price: "10" }),
        tx({
          side: "buy",
          quantity: "100",
          price: "11",
          tradedAt: "2026-02-14",
        }),
      ],
      { ACME: { "2026-01-31": "10", "2026-02-28": "12", "2026-03-31": "12" } },
      { months: 2, now: "2026-03-31" },
    );

    // February: 2400 - 1000 - 1100 contributed; March: flat.
    expect(history.months.map((month) => month.result)).toEqual([
      "300.00",
      "0.00",
    ]);
    expect(history.summary.windowResult).toBe("300.00");
  });

  it("has no result for a month without a return base", () => {
    const history = build(
      [
        tx({
          side: "buy",
          quantity: "100",
          price: "10",
          tradedAt: "2026-02-28",
        }),
      ],
      { ACME: { "2026-02-28": "11", "2026-03-31": "12" } },
      { months: 2, now: "2026-03-31" },
    );

    expect(history.months[0].monthlyReturn).toBeNull();
    expect(history.months[0].result).toBeNull();
    expect(history.months[1].result).toBe("100.00");
    expect(history.summary.windowResult).toBe("100.00");
  });

  it("compounds the months of each calendar year", () => {
    const history = build(
      [
        tx({
          side: "buy",
          quantity: "100",
          price: "10",
          tradedAt: "2025-11-10",
        }),
      ],
      {
        ACME: {
          "2025-11-30": "10",
          "2025-12-31": "11",
          "2026-01-31": "11",
          "2026-02-28": "12.1",
        },
      },
      { months: 3, now: "2026-02-28" },
    );

    expect(history.years).toEqual([
      { year: 2025, months: 1, return: "0.100000", result: "100.00" },
      { year: 2026, months: 2, return: "0.100000", result: "110.00" },
    ]);
  });

  it("ignores contributions when measuring the return", () => {
    // Doubling the position at the same price must not create a return.
    const flat = build(
      [
        tx({ side: "buy", quantity: "100", price: "10" }),
        tx({
          side: "buy",
          quantity: "100",
          price: "10",
          tradedAt: "2026-02-10",
        }),
      ],
      { ACME: { "2026-01-31": "10", "2026-02-28": "10" } },
      { months: 1, now: "2026-02-28" },
    );

    expect(flat.months[0].monthlyReturn).toBe("0.000000");
    expect(flat.months[0].cumulativeReturn).toBe("0.000000");
  });

  it("tracks the drawdown from the peak of the compounded curve", () => {
    const history = build(
      holding,
      { ACME: { "2026-01-31": "10", "2026-02-28": "12", "2026-03-31": "9" } },
      { months: 2 },
    );

    expect(history.months.map((month) => month.drawdown)).toEqual([
      "0.000000",
      "-0.250000",
    ]);
    expect(history.summary.maxDrawdown).toBe("-0.250000");
    expect(history.summary.worstMonth).toMatchObject({
      key: "2026-03",
      returnPercent: "-0.250000",
    });
    expect(history.summary.bestMonth).toMatchObject({ key: "2026-02" });
  });

  it("carries positions without a quote at cost and counts them", () => {
    const history = build(
      [
        tx({ side: "buy", quantity: "100", price: "10" }),
        tx({
          ticker: "DELISTED3",
          side: "buy",
          quantity: "50",
          price: "10",
        }),
      ],
      prices,
      { months: 1, now: "2026-02-28" },
    );
    const [february] = history.months;

    expect(february.marketValue).toBe("1600.00");
    expect(february.costFallbackValue).toBe("500.00");
    expect(february.unquotedPositions).toBe(1);
    expect(history.summary.unquotedPositions).toBe(1);
    expect(
      history.byAsset.find((asset) => asset.ticker === "DELISTED3"),
    ).toMatchObject({ quoteMissing: true, unrealizedPnl: "0.00" });
  });

  it("breaks the last snapshot down by asset class", () => {
    const history = build(
      [
        tx({ side: "buy", quantity: "100", price: "10" }),
        tx({
          ticker: "HGLG11",
          assetClass: "reit",
          side: "buy",
          quantity: "10",
          price: "100",
        }),
      ],
      {
        ACME: { "2026-02-28": "11" },
        HGLG11: { "2026-02-28": "120" },
      },
      { months: 1, now: "2026-02-28" },
    );

    expect(history.byAssetClass).toEqual([
      expect.objectContaining({
        assetClass: "reit",
        marketValue: "1200.00",
        investedCost: "1000.00",
        unrealizedPnl: "200.00",
        unrealizedPnlPercent: "0.200000",
        weight: "0.521739",
        contribution: "0.100000",
        positions: 1,
      }),
      expect.objectContaining({
        assetClass: "stock_br",
        marketValue: "1100.00",
        unrealizedPnl: "100.00",
        weight: "0.478261",
      }),
    ]);
  });

  it("converts foreign holdings at the rate of each snapshot", () => {
    const history = build(
      [
        tx({
          ticker: "AAPL",
          assetClass: "stock_us",
          currency: "USD",
          side: "buy",
          quantity: "10",
          price: "100",
        }),
      ],
      { AAPL: { "2026-01-31": "100", "2026-02-28": "100" } },
      {
        months: 1,
        now: "2026-02-28",
        rateAt: (day) => (day >= "2026-02-01" ? "6" : "5"),
      },
    );
    const [february] = history.months;

    // The asset is flat in USD; the whole return comes from the FX move.
    expect(february.marketValue).toBe("6000.00");
    expect(february.monthlyReturn).toBe("0.200000");
    expect(february.usdBrlRate).toBe("6");
  });

  it("books realized results inside the window only", () => {
    const history = build(
      [
        tx({ side: "buy", quantity: "100", price: "10" }),
        tx({
          side: "sell",
          quantity: "50",
          price: "12",
          tradedAt: "2026-02-10",
        }),
      ],
      { ACME: { "2026-01-31": "10", "2026-02-28": "12" } },
      { months: 1, now: "2026-02-28" },
    );

    expect(history.months[0].realizedPnl).toBe("100.00");
    expect(history.summary.realizedPnl).toBe("100.00");
    expect(history.months[0].netFlow).toBe("-600.00");
  });

  it("leaves the return undefined while there is nothing invested", () => {
    const history = build(
      [tx({ side: "buy", tradedAt: "2026-03-10" })],
      { ACME: { "2026-03-31": "10" } },
      { months: 2 },
    );

    expect(history.months[0].monthlyReturn).toBeNull();
    expect(history.months[0].cumulativeReturn).toBeNull();
    expect(history.months[1].monthlyReturn).not.toBeNull();
    expect(history.summary.monthsWithReturn).toBe(1);
  });

  it("annualizes only windows of at least six months", () => {
    const short = build(holding, prices, { months: 2 });

    expect(short.summary.annualizedReturn).toBeNull();
    expect(short.summary.moneyWeightedReturn).toBeNull();
  });

  it("matches the time-weighted return without contributions", () => {
    const year = build(
      [
        tx({
          side: "buy",
          quantity: "100",
          price: "10",
          tradedAt: "2025-06-01",
        }),
      ],
      { ACME: { "2025-12-31": "10", "2026-12-31": "12" } },
      { months: 12, now: "2026-12-31" },
    );

    expect(year.summary.moneyWeightedReturn).toBe("0.200000");
  });

  it("penalizes a contribution made before a fall", () => {
    const history = build(
      [
        tx({
          side: "buy",
          quantity: "100",
          price: "10",
          tradedAt: "2025-06-01",
        }),
        tx({
          side: "buy",
          quantity: "100",
          price: "12",
          tradedAt: "2026-07-01",
        }),
      ],
      { ACME: { "2025-12-31": "10", "2026-12-31": "9" } },
      { months: 12, now: "2026-12-31" },
    );

    // 1,000 held and 1,200 added mid-year end at 1,800.
    expect(history.summary.moneyWeightedReturn).toBe("-0.243397");
  });
});

describe("moneyWeightedReturn", () => {
  const flow = (day: string, amount: string) => ({
    day,
    amount: toDecimal(amount),
  });

  it("solves the yearly rate that grows every flow into the end value", () => {
    // Up 20% in the first half, then a large contribution right before a
    // 10% fall: the assets gained 8%, the money lost.
    expect(
      moneyWeightedReturn(
        [flow("2025-01-01", "10000"), flow("2025-07-02", "50000")],
        "2026-01-01",
        toDecimal("55800"),
      ),
    ).toBe("-0.117164");
  });

  it("treats a sale as money taken out", () => {
    expect(
      moneyWeightedReturn(
        [flow("2025-01-01", "1000"), flow("2025-06-01", "-500")],
        "2026-01-01",
        toDecimal("600"),
      ),
    ).toBe("0.139896");
  });

  it("refuses spans shorter than six months", () => {
    expect(
      moneyWeightedReturn(
        [flow("2025-10-01", "1000")],
        "2026-01-01",
        toDecimal("1100"),
      ),
    ).toBeNull();
  });

  it("has no rate without money invested or without a solution", () => {
    expect(moneyWeightedReturn([], "2026-01-01", toDecimal("0"))).toBeNull();
    // Money only ever added, yet the end value is negative: no rate fits.
    expect(
      moneyWeightedReturn(
        [flow("2025-01-01", "1000")],
        "2026-01-01",
        toDecimal("-1"),
      ),
    ).toBeNull();
  });
});

/**
 * Month flows moved from one scan of the ledger per month to a single pass.
 * The values are pinned against an independent sum so the single pass cannot
 * drift on month boundaries, backdated trades or a rate that changes by day.
 */
describe("month flows", () => {
  function flowLedger(): ConsolidationInput[] {
    return [
      // Before the window: must not reach any month.
      tx({ side: "buy", tradedAt: "2025-11-20", quantity: "10", price: "10" }),
      // Exactly on the baseline month end: still outside the window.
      tx({ side: "buy", tradedAt: "2025-12-31", quantity: "5", price: "20" }),
      // First day inside the first month.
      tx({ side: "buy", tradedAt: "2026-01-01", quantity: "7", price: "30" }),
      tx({
        side: "buy",
        tradedAt: "2026-01-31",
        quantity: "3",
        price: "40",
        fees: "1.50",
      }),
      tx({
        side: "sell",
        tradedAt: "2026-02-10",
        quantity: "4",
        price: "50",
        fees: "2.25",
      }),
      // USD trade, converted at its own trade-day rate.
      tx({
        side: "buy",
        ticker: "AAPL",
        assetClass: "stock_us",
        currency: "USD",
        tradedAt: "2026-02-20",
        quantity: "2",
        price: "100",
      }),
      tx({ side: "buy", tradedAt: "2026-03-05", quantity: "1", price: "60" }),
      // Backdated write into an earlier month of the window.
      tx({ side: "buy", tradedAt: "2026-01-15", quantity: "2", price: "25" }),
    ];
  }

  /** BRL per USD, deliberately different per day. */
  const rateByDay: Record<string, string> = {
    "2026-02-20": "5.5",
    "2026-02-28": "5.6",
  };
  const rateAt = (day: string) => rateByDay[day] ?? "5";

  function expectedNetFlow(
    transactions: ConsolidationInput[],
    previous: string,
    current: string,
  ): number {
    let total = 0;

    for (const entry of transactions) {
      if (entry.tradedAt <= previous || entry.tradedAt > current) {
        continue;
      }

      const cash = Number(tradeCashTotal(entry));
      const signed = entry.side === "buy" ? cash : -cash;
      const rate =
        entry.currency === "BRL"
          ? 1
          : Number(rateAt(entry.tradedAt) ?? rateAt(current));

      total += signed * rate;
    }

    return total;
  }

  it("assigns every trade to exactly one month of the window", () => {
    const transactions = flowLedger();
    const snapshots = performanceSnapshots(3, at("2026-03-31"));
    const history = buildPerformanceHistory({
      transactions,
      snapshots,
      displayCurrency: "BRL",
      priceAt: () => "45",
      rateAt,
    });

    expect(history.months.map((month) => month.key)).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
    ]);

    let previous = snapshots[0].asOf;

    for (const month of history.months) {
      expect(Number(month.netFlow)).toBeCloseTo(
        expectedNetFlow(transactions, previous, month.asOf),
        2,
      );
      previous = month.asOf;
    }

    // Nothing before the baseline leaked in, and the window sums up.
    const windowTotal = history.months.reduce(
      (sum, month) => sum + Number(month.netFlow),
      0,
    );

    expect(Number(history.months.at(-1)?.cumulativeNetFlow)).toBeCloseTo(
      windowTotal,
      2,
    );
    expect(windowTotal).toBeCloseTo(
      expectedNetFlow(transactions, snapshots[0].asOf, "2026-03-31"),
      2,
    );
  });

  it("is unaffected by the order the ledger arrives in", () => {
    const transactions = flowLedger();
    const shuffled = [...transactions].reverse();
    const options = {
      snapshots: performanceSnapshots(3, at("2026-03-31")),
      displayCurrency: "BRL" as const,
      priceAt: () => "45",
      rateAt,
    };

    expect(
      buildPerformanceHistory({ ...options, transactions: shuffled }),
    ).toEqual(buildPerformanceHistory({ ...options, transactions }));
  });
});

describe("withLiveBalances", () => {
  const holding = [tx({ side: "buy", quantity: "100", price: "10" })];
  const prices = {
    ACME: {
      "2026-01-31": "10",
      "2026-02-28": "11",
      "2026-03-31": "12",
    },
  };

  it("adds cash to today's totals and keeps the series cash-free", () => {
    const plain = build(holding, prices);
    const history = withLiveBalances(plain, {
      cash: "1000.00",
      fixedIncome: "0",
      fixedIncomePositions: 0,
    });

    expect(history.summary).toMatchObject({
      currentValue: "2200.00",
      investedCost: "2000.00",
      unrealizedPnl: "200.00",
      // 200 over 1000 of stock cost plus 1000 of cash.
      unrealizedPnlPercent: "0.100000",
      cashValue: "1000.00",
      cumulativeReturn: plain.summary.cumulativeReturn,
    });
    expect(history.months).toEqual(plain.months);
    expect(
      history.byAssetClass.map((entry) => [entry.assetClass, entry.weight]),
    ).toEqual([
      ["stock_br", "0.545455"],
      ["cash", "0.454545"],
    ]);
    expect(history.byAsset[0]?.contribution).toBe("0.100000");
  });

  it("leaves the history untouched without live balances", () => {
    const plain = build(holding, prices);

    expect(
      withLiveBalances(plain, {
        cash: "0",
        fixedIncome: "0",
        fixedIncomePositions: 0,
      }),
    ).toBe(plain);
  });
});

describe("trade-date FX in performance", () => {
  it("values cost basis at the purchase rate, not the month-end rate", () => {
    const history = build(
      [
        tx({
          ticker: "COST",
          assetClass: "stock_us",
          currency: "USD",
          side: "buy",
          quantity: "10",
          price: "100",
          usdBrlRate: "4",
        }),
      ],
      {
        COST: { "2026-01-31": "100", "2026-02-28": "100", "2026-03-31": "100" },
      },
    );

    // Price flat in USD; BRL value 1000 × 5 against cost 1000 × 4.
    expect(history.summary).toMatchObject({
      currentValue: "5000.00",
      investedCost: "4000.00",
      unrealizedPnl: "1000.00",
    });
  });
});

describe("fixed income in performance", () => {
  const stock = tx({ side: "buy", quantity: "100", price: "10" });
  const deposit = tx({
    ticker: "TESOURO SELIC 2031",
    assetClass: "fixed_income",
    side: "buy",
    quantity: "1",
    price: "5000",
    tradedAt: "2026-02-10",
  });
  const prices = {
    ACME: { "2026-01-31": "10", "2026-02-28": "10", "2026-03-31": "10" },
    // A manual balance series is flat at today's value; it must be ignored.
    "TESOURO SELIC 2031": {
      "2026-01-31": "5400",
      "2026-02-28": "5400",
      "2026-03-31": "5400",
    },
  };

  it("keeps a fixed-income deposit out of monthly values and flows", () => {
    const history = build([stock, deposit], prices);

    expect(history.months.map((month) => month.marketValue)).toEqual([
      "1000.00",
      "1000.00",
    ]);
    expect(history.months.map((month) => month.netFlow)).toEqual([
      "0.00",
      "0.00",
    ]);
    expect(history.months.map((month) => month.monthlyReturn)).toEqual([
      "0.000000",
      "0.000000",
    ]);
  });

  it("adds today's balance to the value but never to the return base", () => {
    const plain = build([stock, deposit], prices);
    const live = liveFixedIncome(
      [stock, deposit],
      { "TESOURO SELIC 2031": "5400" },
      "BRL",
      null,
    );
    const history = withLiveBalances(plain, {
      cash: "0",
      fixedIncome: live.value,
      fixedIncomePositions: live.positions,
    });

    expect(live).toEqual({ value: "5400.00", positions: 1 });
    expect(history.summary).toMatchObject({
      currentValue: "6400.00",
      investedCost: "1000.00",
      unrealizedPnl: "0.00",
      fixedIncomeValue: "5400.00",
    });
    expect(
      history.byAssetClass.find((entry) => entry.assetClass === "fixed_income"),
    ).toMatchObject({ marketValue: "5400.00", unrealizedPnlPercent: null });
  });
});
