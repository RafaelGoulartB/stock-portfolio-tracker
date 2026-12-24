import { describe, expect, it } from "vitest";
import type { BenchmarkSeries } from "../lib/benchmarks";
import { formatDecimal, toDecimal } from "../lib/decimal";
import type { DividendEvent } from "../lib/dividends";
import {
  benchmarkLevels,
  compareWithBenchmark,
  convertLevels,
  incomeFlows,
  mergeDuplicatePayouts,
  serializeComparison,
} from "./benchmarks";
import { attachDividendEntitlements } from "./dividends";
import {
  buildPerformanceHistory,
  type DatedFlow,
  type PerformanceBuildInput,
  portfolioReturnWindow,
} from "./performance";
import type { ConsolidationInput } from "./positions";

/** Baseline 31 January, February complete, March still running on the 16th. */
const SNAPSHOTS = [
  { key: "2026-01", asOf: "2026-01-31", baseline: true },
  { key: "2026-02", asOf: "2026-02-28", baseline: false },
  { key: "2026-03", asOf: "2026-03-16", baseline: false },
];

function trade(partial: Partial<ConsolidationInput>): ConsolidationInput {
  return {
    ticker: "ACME",
    assetClass: "stock_br",
    currency: "BRL",
    side: "buy",
    quantity: "100",
    price: "10",
    fees: "0",
    tradedAt: "2026-01-15",
    createdAt: new Date("2026-01-15T12:00:00Z"),
    ...partial,
  };
}

function input(
  prices: Record<string, string>,
  overrides: Partial<PerformanceBuildInput> = {},
): PerformanceBuildInput {
  return {
    transactions: [trade({})],
    snapshots: SNAPSHOTS,
    displayCurrency: "BRL",
    priceAt: (_ticker, day) => prices[day] ?? null,
    rateAt: () => null,
    ...overrides,
  };
}

const FLAT = { "2026-01-31": "10", "2026-02-28": "10", "2026-03-16": "10" };

function closes(points: Record<string, string>): BenchmarkSeries {
  return {
    currency: "BRL",
    kind: "level",
    points: Object.entries(points).map(([asOf, close]) => ({ asOf, close })),
  };
}

function rates(
  kind: "daily_rate" | "monthly_rate",
  points: Record<string, string>,
): BenchmarkSeries {
  return {
    currency: "BRL",
    kind,
    points: Object.entries(points).map(([asOf, rate]) => ({ asOf, rate })),
  };
}

function compare(
  build: PerformanceBuildInput,
  series: BenchmarkSeries,
  income: DatedFlow[] = [],
) {
  const result = compareWithBenchmark(
    portfolioReturnWindow(build, income),
    benchmarkLevels(series),
  );

  return result && serializeComparison(result);
}

function payout(partial: Partial<DividendEvent>): DividendEvent {
  return {
    id: "id",
    ticker: "ACME",
    currency: "BRL",
    amountPerShare: "1.00000000",
    declarationDate: null,
    exDate: "2026-02-10",
    recordDate: null,
    paymentDate: null,
    source: "yahoo",
    ...partial,
  };
}

describe("benchmarkLevels", () => {
  it("compounds only the daily rates dated inside each month", () => {
    const levelAt = benchmarkLevels(
      rates("daily_rate", {
        "2026-01-30": "0.05",
        "2026-02-02": "0.01",
        "2026-02-03": "0.01",
        "2026-02-06": "0.02",
      }),
    );
    const growth = (from: string, to: string) =>
      Number(levelAt(to)) / Number(levelAt(from));

    // 1.01 × 1.01 × 1.02; the January rate belongs to January.
    expect(growth("2026-01-31", "2026-02-07")).toBeCloseTo(1.040502, 10);
  });

  it("has no level once a daily series stops or skips days", () => {
    const stopped = benchmarkLevels(
      rates("daily_rate", { "2026-02-02": "0.01", "2026-02-03": "0.01" }),
    );
    const holed = benchmarkLevels(
      rates("daily_rate", { "2026-02-02": "0.01", "2026-02-20": "0.01" }),
    );

    expect(stopped("2026-02-10")).not.toBeNull();
    expect(stopped("2026-02-11")).toBeNull();
    expect(stopped("2026-02-01")).toBeNull();
    // The rates between the 2nd and the 20th are unknown, not zero.
    expect(holed("2026-02-20")).toBeNull();
  });

  it("spreads a monthly rate over its days and stops at a hole", () => {
    const levelAt = benchmarkLevels(
      rates("monthly_rate", {
        "2026-01-01": "0.02",
        "2026-02-01": "0.01",
        "2026-04-01": "0.03",
      }),
    );

    expect(formatDecimal(levelAt("2026-01-31") ?? 0n)).toBe("102000.00000000");
    expect(formatDecimal(levelAt("2026-02-14") ?? 0n)).toBe("102510.00000000");
    expect(formatDecimal(levelAt("2026-02-28") ?? 0n)).toBe("103020.00000000");
    expect(levelAt("2026-03-10")).toBeNull();
    expect(levelAt("2026-04-30")).toBeNull();
  });
});

describe("convertLevels", () => {
  const levelAt = benchmarkLevels(
    closes({ "2026-01-31": "100", "2026-02-28": "110" }),
  );
  const rateAt = (day: string) => (day === "2026-01-31" ? "5" : "5.5");

  it("adds the currency move in both directions", () => {
    const brl = convertLevels(levelAt, "USD", "BRL", rateAt);
    const usd = convertLevels(levelAt, "BRL", "USD", rateAt);

    expect(formatDecimal(brl("2026-02-28") ?? 0n, 2)).toBe("605.00");
    expect(formatDecimal(usd("2026-02-28") ?? 0n, 2)).toBe("20.00");
  });

  it("has no level without a rate", () => {
    expect(
      convertLevels(levelAt, "USD", "BRL", () => null)("2026-02-28"),
    ).toBeNull();
  });
});

describe("compareWithBenchmark", () => {
  const index = closes({
    "2026-01-30": "100",
    "2026-02-10": "105",
    "2026-02-27": "110",
    "2026-03-16": "121",
  });

  it("compounds the benchmark on the portfolio's own month ends", () => {
    const result = compare(
      input({ "2026-01-31": "10", "2026-02-28": "11", "2026-03-16": "11" }),
      index,
    );

    expect(result).toMatchObject({
      through: "2026-03",
      complete: true,
      benchmarkReturn: "0.210000",
      portfolioReturn: "0.100000",
      difference: "-0.110000",
    });
    expect(result?.months.map((month) => month.monthlyReturn)).toEqual([
      "0.100000",
      "0.100000",
    ]);
  });

  it("invests every contribution and sale in the benchmark on its day", () => {
    const build = input(FLAT, {
      transactions: [
        trade({}),
        trade({ quantity: "50", tradedAt: "2026-02-10" }),
        trade({ side: "sell", quantity: "20", tradedAt: "2026-02-28" }),
      ],
    });

    // 1000 × 121/100 + 500 × 121/105 − 200 × 121/110
    expect(compare(build, index)?.sameCashFlow).toEqual({
      benchmarkValue: "1566.19",
      portfolioValue: "1300.00",
      difference: "-266.19",
    });
  });

  it("compares an unpublished month with nothing, never with zero", () => {
    const result = compare(
      input({ "2026-01-31": "10", "2026-02-28": "11", "2026-03-16": "5" }),
      rates("monthly_rate", { "2026-01-01": "0.02", "2026-02-01": "0.01" }),
    );

    expect(result).toMatchObject({
      through: "2026-02",
      asOf: "2026-02-28",
      complete: false,
      benchmarkReturn: "0.010000",
      // March's fall is outside the months both sides cover.
      portfolioReturn: "0.100000",
      sameCashFlow: { benchmarkValue: "1010.00", portfolioValue: "1100.00" },
    });
    expect(result?.months[1]).toEqual({
      key: "2026-03",
      monthlyReturn: null,
      cumulativeReturn: null,
    });
  });

  it("counts only months in which the portfolio has a return", () => {
    const result = compare(
      input(FLAT, { transactions: [trade({ tradedAt: "2026-03-02" })] }),
      index,
    );

    expect(result?.months[0]?.cumulativeReturn).toBeNull();
    expect(result?.benchmarkReturn).toBe("0.100000");
  });

  it("is unavailable without a level at the baseline or without returns", () => {
    expect(compare(input(FLAT), closes({ "2026-02-27": "1" }))).toBeNull();
    expect(compare(input(FLAT, { transactions: [] }), index)).toBeNull();
  });
});

describe("dividends in the portfolio return", () => {
  const exDividend = {
    "2026-01-31": "10",
    "2026-02-28": "9",
    "2026-03-16": "9",
  };

  it("keeps the price return identical to the history without income", () => {
    const build = input(exDividend);
    const window = portfolioReturnWindow(build);
    const history = buildPerformanceHistory(build);

    expect(
      window.months.map((month) =>
        formatDecimal(month.cumulativeReturn ?? 0n, 6),
      ),
    ).toEqual(history.months.map((month) => month.cumulativeReturn));
  });

  it("offsets the ex-dividend fall exactly once", () => {
    const window = portfolioReturnWindow(input(exDividend), [
      { day: "2026-02-28", amount: toDecimal("100") },
    ]);

    expect(window.months.map((month) => month.cumulativeReturn)).toEqual([
      0n,
      0n,
    ]);
  });

  it("does not count a reinvested dividend as new money or as a second gain", () => {
    const build = input(exDividend, {
      transactions: [
        trade({}),
        trade({ quantity: "10", price: "10", tradedAt: "2026-02-28" }),
      ],
      priceAt: (_ticker, day) => (day === "2026-01-31" ? "11" : "10"),
    });
    const window = portfolioReturnWindow(build, [
      { day: "2026-02-28", amount: toDecimal("100") },
    ]);

    // 1100 → 1100 worth of shares, the last 100 bought with the dividend.
    expect(window.months[0]?.monthlyReturn).toBe(0n);
  });

  it("takes the dividend out of the benchmark on the same day", () => {
    const flat = closes({
      "2026-01-30": "100",
      "2026-02-27": "100",
      "2026-03-16": "100",
    });
    const result = compare(input(exDividend), flat, [
      { day: "2026-02-28", amount: toDecimal("100") },
    ]);

    // Same result on both sides: 100 paid out and 900 left.
    expect(result?.sameCashFlow).toEqual({
      benchmarkValue: "900.00",
      portfolioValue: "900.00",
      difference: "0.00",
    });
  });
});

describe("incomeFlows", () => {
  const range = {
    after: "2026-01-31",
    until: "2026-03-16",
    displayCurrency: "BRL" as const,
    rateAt: (day: string) => (day === "2026-02-20" ? "5" : "6"),
  };
  const entitled = (events: DividendEvent[], currency: "BRL" | "USD" = "BRL") =>
    attachDividendEntitlements(events, [trade({ currency })], range.until);

  it("dates income on the payment, or on the ex-date when unknown", () => {
    const { flows, total } = incomeFlows({
      ...range,
      events: entitled([
        payout({ exDate: "2026-02-10" }),
        // Fell before the window, paid inside it.
        payout({ exDate: "2026-01-20", paymentDate: "2026-02-12" }),
        // Fell inside the window, still to be paid.
        payout({ exDate: "2026-03-10", paymentDate: "2026-04-10" }),
        payout({ exDate: "2026-01-20" }),
      ]),
    });

    expect(flows).toEqual([
      { day: "2026-02-10", amount: toDecimal("100") },
      { day: "2026-02-12", amount: toDecimal("100") },
    ]);
    expect(formatDecimal(total, 2)).toBe("200.00");
  });

  it("converts at the rate of the income day and isolates USD income", () => {
    const { total, usdTotal } = incomeFlows({
      ...range,
      events: entitled(
        [payout({ currency: "USD", exDate: "2026-02-20" })],
        "USD",
      ),
    });

    expect(formatDecimal(total, 2)).toBe("500.00");
    expect(usdTotal).toBe(total);
  });
});

describe("mergeDuplicatePayouts", () => {
  it("keeps one event when two providers report the same payout", () => {
    const merged = mergeDuplicatePayouts([
      payout({
        source: "alpha_vantage",
        amountPerShare: "1.00400000",
        exDate: "2026-02-11",
        paymentDate: "2026-02-25",
      }),
      payout({}),
      payout({ source: "alpha_vantage", exDate: "2026-03-10" }),
      payout({ ticker: "OTHER" }),
    ]);

    expect(
      merged.map((event) => [
        event.ticker,
        event.exDate,
        event.amountPerShare,
        event.paymentDate,
      ]),
    ).toEqual([
      ["ACME", "2026-02-10", "1.00000000", "2026-02-25"],
      ["OTHER", "2026-02-10", "1.00000000", null],
      ["ACME", "2026-03-10", "1.00000000", null],
    ]);
  });
});
