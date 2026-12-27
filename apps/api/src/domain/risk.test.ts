import { describe, expect, it } from "vitest";
import {
  type DatedClose,
  measureRisk,
  type RiskHolding,
  type RiskInput,
  riskRange,
  riskWeekEnds,
  weeklyCloses,
} from "./risk";
import { rankCorrelations, regress, tightGroups } from "./risk-stats";

/** Friday closes that produce exactly these weekly returns. */
function closesOf(returns: readonly number[], weekEnds: readonly string[]) {
  let close = 100;

  return weekEnds.map((asOf, i): DatedClose => {
    close *= 1 + (i === 0 ? 0 : returns[i - 1]);
    return { asOf, close: String(close) };
  });
}

function weeksOf(count: number): string[] {
  return riskWeekEnds("2026-12-24", count);
}

function holding(
  ticker: string,
  value: string | null,
  closes: DatedClose[] | null,
  extra: Partial<RiskHolding> = {},
): RiskHolding {
  return {
    ticker,
    assetClass: "stock_br",
    currency: "BRL",
    categoryId: null,
    value,
    closes,
    ...extra,
  };
}

function cash(value: string, weekEnds: readonly string[]): RiskHolding {
  return holding(
    "CASH",
    value,
    weekEnds.map((asOf) => ({ asOf, close: "1" })),
    { assetClass: "cash" },
  );
}

function measure(
  holdings: RiskHolding[],
  weekEnds: string[],
  extra: Partial<RiskInput> = {},
) {
  return measureRisk({
    displayCurrency: "BRL",
    weekEnds,
    holdings,
    rates: null,
    flatFx: false,
    ibovespa: null,
    sp500: null,
    ...extra,
  });
}

/** Deterministic returns without any pattern shared between seeds. */
function noise(seed: number, count: number, size = 0.03): number[] {
  let state = seed;

  return Array.from({ length: count }, () => {
    state = (state * 48271) % 2147483647;
    return (state / 2147483647 - 0.5) * 2 * size;
  });
}

const total = (shares: { riskShare: string | null }[]) =>
  shares.reduce((sum, { riskShare }) => sum + Number(riskShare), 0);

describe("riskWeekEnds", () => {
  it("ends on the last Friday before today, never on a week in progress", () => {
    expect(riskWeekEnds("2026-12-24", 1)).toEqual(["2026-12-11", "2026-12-18"]);
    expect(riskWeekEnds("2026-12-18", 1).at(-1)).toBe("2026-12-11");
    expect(riskWeekEnds("2026-12-19", 1).at(-1)).toBe("2026-12-18");
    expect(riskWeekEnds("2026-12-24")).toHaveLength(105);
  });

  it("asks for enough history to close the first week", () => {
    expect(riskRange(["2026-12-11", "2026-12-18"])).toEqual({
      start: "2026-12-01",
      end: "2026-12-18",
    });
  });
});

describe("weeklyCloses", () => {
  it("carries a close over a holiday but not over a hole", () => {
    expect(
      weeklyCloses(
        [
          { asOf: "2026-12-02", close: "10" },
          { asOf: "2026-12-10", close: "11" },
        ],
        ["2026-11-27", "2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"],
      ),
    ).toEqual([null, 10, 11, 11, null]);
  });
});

describe("measureRisk", () => {
  /**
   * By hand, half the money in each: A returns +10%, -10%, +10%, -10% and B
   * returns +2%, -2%, -2%, +2%. The portfolio returns 6%, -6%, 4%, -4%.
   * Sums of squares over n - 1 = 3 (all means are zero):
   *   var(P) = (36 + 36 + 16 + 16) / 3 = 104/3   (in %²)
   *   cov(A, P) = (60 + 60 + 40 + 40) / 3 = 200/3
   *   cov(B, P) = (12 + 12 - 8 - 8) / 3 = 8/3
   * Shares: A = 0.5 · 200/104 = 0.961538, B = 0.5 · 8/104 = 0.038462.
   */
  it("matches a two-asset case computed by hand", () => {
    const weekEnds = weeksOf(4);
    const { measurement } = measure(
      [
        holding("A", "500", closesOf([0.1, -0.1, 0.1, -0.1], weekEnds)),
        holding("B", "500", closesOf([0.02, -0.02, -0.02, 0.02], weekEnds)),
      ],
      weekEnds,
    );

    expect(measurement?.assets).toMatchObject([
      { ticker: "A", weight: "0.50000000", riskShare: "0.96153846" },
      { ticker: "B", weight: "0.50000000", riskShare: "0.03846154" },
    ]);
    expect(Number(measurement?.volatility)).toBeCloseTo(
      Math.sqrt((0.0104 / 3) * 52),
      8,
    );
    expect(measurement?.halfOfRiskIn).toBe(1);
    // 1.06 → 0.9964 → 1.036256 → 0.99480576, from the high of 1.06.
    expect(measurement?.maxDrawdown).toEqual({
      percent: "-0.06150400",
      money: "-61.50",
      peak: weekEnds[1],
      trough: weekEnds[4],
      recovered: null,
    });
    expect(measurement?.worstWeek).toEqual({
      percent: "-0.06000000",
      money: "-60.00",
      weekEnd: weekEnds[2],
    });
    expect(measurement?.worstMonth.percent).toBe("-0.00519424");
  });

  it("dates the recovery of a fall", () => {
    const weekEnds = weeksOf(4);
    const { measurement } = measure(
      [holding("A", "100", closesOf([0.1, -0.2, 0.3, 0.1], weekEnds))],
      weekEnds,
    );

    expect(measurement?.maxDrawdown).toMatchObject({
      percent: "-0.20000000",
      peak: weekEnds[1],
      trough: weekEnds[2],
      recovered: weekEnds[3],
    });
  });

  it("splits the whole of the swings, by asset, category and currency", () => {
    const weekEnds = weeksOf(104);
    const rates = closesOf(noise(9, 104, 0.02), weekEnds);
    const { measurement } = measure(
      [
        holding("A", "123.45", closesOf(noise(1, 104), weekEnds), {
          categoryId: "br",
        }),
        holding("B", "67.89", closesOf(noise(2, 104), weekEnds)),
        holding("C", "310.10", closesOf(noise(3, 104), weekEnds), {
          currency: "USD",
          assetClass: "stock_us",
          categoryId: "us",
        }),
        cash("50", weekEnds),
      ],
      weekEnds,
      { rates },
    );

    expect(total(measurement?.assets ?? [])).toBeCloseTo(1, 7);
    expect(total(measurement?.byCategory ?? [])).toBeCloseTo(1, 7);
    expect(total(measurement?.byCurrency ?? [])).toBeCloseTo(1, 7);
    expect(measurement?.byCategory.map(({ key }) => key).sort()).toEqual([
      "br",
      "cash",
      "none",
      "us",
    ]);
  });

  it("lets cash dilute every swing without swinging itself", () => {
    const weekEnds = weeksOf(20);
    const asset = holding("A", "100", closesOf(noise(1, 20), weekEnds));
    const alone = measure([asset], weekEnds).measurement;
    const diluted = measure(
      [asset, cash("100", weekEnds)],
      weekEnds,
    ).measurement;

    expect(Number(diluted?.volatility)).toBeCloseTo(
      Number(alone?.volatility) / 2,
      7,
    );
    expect(diluted?.assets.find((row) => row.ticker === "CASH")).toMatchObject({
      weight: "0.50000000",
      riskShare: "0.00000000",
    });
  });

  it("moves BRL cash with the dollar when the display currency is USD", () => {
    const weekEnds = weeksOf(20);
    const dollars = holding(
      "D",
      "100",
      closesOf(new Array(20).fill(0), weekEnds),
      {
        currency: "USD",
      },
    );
    const { measurement } = measure(
      [dollars, cash("100", weekEnds)],
      weekEnds,
      {
        displayCurrency: "USD",
        rates: closesOf(noise(9, 20), weekEnds),
      },
    );

    expect(measurement?.assets).toMatchObject([
      { ticker: "CASH", riskShare: "1.00000000" },
      { ticker: "D", riskShare: "0.00000000" },
    ]);
  });

  it("does not claim portfolio coverage or weights when any held price is missing", () => {
    const weeks = weeksOf(20);
    const full = closesOf(noise(1, 20), weeks);
    const { excluded, measurement } = measure(
      [
        holding("FULL", "600", full),
        holding("UNPRICED", null, full),
        holding("IPO", "200", full.slice(12)),
        cash("0", weeks),
      ],
      weeks,
    );
    expect(excluded).toMatchObject([
      { ticker: "IPO", reason: "short_history", weight: null },
      { ticker: "UNPRICED", reason: "no_price", weight: null },
    ]);
    expect(measurement).toMatchObject({
      coverage: null,
      measuredValue: "600.00",
      assets: [{ ticker: "FULL", weight: "1.00000000" }],
    });
  });

  it("leaves out and reports what has no complete history", () => {
    const weekEnds = weeksOf(20);
    const full = closesOf(noise(1, 20), weekEnds);
    const { excluded, measurement } = measure(
      [
        holding("FULL", "600", full),
        holding("IPO", "200", full.slice(12)),
        holding("DOWN", "150", null),
        holding("HOLE", "50", [...full.slice(0, 8), ...full.slice(12)]),
      ],
      weekEnds,
    );

    expect(excluded).toEqual([
      expect.objectContaining({
        ticker: "IPO",
        reason: "short_history",
        weight: "0.20000000",
        since: weekEnds[12],
      }),
      expect.objectContaining({
        ticker: "DOWN",
        reason: "no_history",
        weight: "0.15000000",
      }),
      expect.objectContaining({ ticker: "HOLE", reason: "gaps" }),
    ]);
    expect(measurement).toMatchObject({
      coverage: "0.60000000",
      measuredValue: "600.00",
      assets: [{ ticker: "FULL", weight: "1.00000000" }],
    });
  });

  it("keeps the assets that need no conversion when the rate fails", () => {
    const weekEnds = weeksOf(20);
    const closes = closesOf(noise(1, 20), weekEnds);
    const { excluded, measurement } = measure(
      [
        holding("BR", "100", closes),
        holding("US", "100", closes, { currency: "USD" }),
      ],
      weekEnds,
    );

    expect(excluded).toMatchObject([{ ticker: "US", reason: "fx" }]);
    expect(measurement?.assets).toHaveLength(1);
  });

  it("measures nothing out of cash alone", () => {
    const weekEnds = weeksOf(20);

    expect(
      measure([cash("100", weekEnds), holding("A", "1", null)], weekEnds)
        .measurement,
    ).toBeNull();
  });

  it("has no shares to split when nothing moved", () => {
    const weekEnds = weeksOf(20);
    const still = closesOf(new Array(20).fill(0), weekEnds);
    const { measurement } = measure(
      [holding("A", "100", still), holding("B", "100", still)],
      weekEnds,
      { ibovespa: still },
    );

    expect(measurement).toMatchObject({
      volatility: "0.00000000",
      maxDrawdown: { percent: "0.00000000", money: "0.00" },
      dominantWeek: null,
      ibovespa: { ratio: null },
      halfOfRiskIn: null,
      together: [],
      assets: [{ riskShare: null }, { riskShare: null }],
      stress: { explained: null },
    });
  });

  it("groups holdings that move alike, not those that shared one crash", () => {
    const weekEnds = weeksOf(104);
    const crash = (returns: number[]) =>
      returns.map((value, week) => (week === 50 ? -0.4 : value));
    const base = noise(1, 104);
    const twin = noise(2, 104, 0.006).map((value, i) => base[i] + value);
    const { measurement } = measure(
      [
        holding("A", "100", closesOf(crash(base), weekEnds)),
        holding("A2", "300", closesOf(crash(twin), weekEnds)),
        holding("B", "100", closesOf(crash(noise(3, 104)), weekEnds)),
        holding("C", "100", closesOf(crash(noise(4, 104)), weekEnds)),
        cash("100", weekEnds),
      ],
      weekEnds,
    );

    expect(measurement?.together).toHaveLength(1);
    expect(measurement?.together[0]).toMatchObject({
      tickers: ["A2", "A"],
      weight: "0.57142857",
    });
    expect(Number(measurement?.together[0]?.sameDirection)).toBeGreaterThan(
      0.8,
    );
    expect(measurement?.dominantWeek?.weekEnd).toBe(weekEnds[51]);
  });

  describe("stress", () => {
    const weekEnds = weeksOf(104);
    const ibovespa = noise(5, 104);
    const sp500 = noise(6, 104);
    // The dollar falls when the Ibovespa rises, as it tends to do.
    const dollar = noise(7, 104, 0.01).map((v, i) => v - 0.5 * ibovespa[i]);
    const factors = {
      ibovespa: closesOf(ibovespa, weekEnds),
      sp500: closesOf(sp500, weekEnds),
      rates: closesOf(dollar, weekEnds),
    };
    const returns = ibovespa.map(
      (value, i) => 0.8 * value + 0.3 * sp500[i] + 0.4 * dollar[i],
    );
    const book = [holding("A", "1000", closesOf(returns, weekEnds))];
    const shocks = (extra: Partial<RiskInput>) =>
      Object.fromEntries(
        (
          measure(book, weekEnds, { ...factors, ...extra }).measurement?.stress
            .shocks ?? []
        ).map(({ id, result }) => [id, result]),
      );

    it("separates factors that move together", () => {
      expect(shocks({})).toEqual({
        ibovespa: { percent: "-0.24000000", money: "-240.00" },
        sp500: { percent: "-0.09000000", money: "-90.00" },
        bothMarkets: { percent: "-0.33000000", money: "-330.00" },
        usdBrl: { percent: "-0.06000000", money: "-60.00" },
      });
    });

    it("answers only the shocks whose factors have data", () => {
      expect(shocks({ sp500: null })).toMatchObject({
        ibovespa: expect.anything(),
        sp500: null,
        bothMarkets: null,
        usdBrl: expect.anything(),
      });
      expect(shocks({ flatFx: true }).usdBrl).toBeNull();
    });
  });
});

describe("risk statistics", () => {
  it("does not chain A and C together through B", () => {
    expect(
      tightGroups(
        [
          [1, 0.9, 0.2],
          [0.9, 1, 0.7],
          [0.2, 0.7, 1],
        ],
        0.6,
      ),
    ).toEqual([[0, 1]]);
  });

  it("correlates by rank, sharing ties and skipping flat series", () => {
    const [first] = rankCorrelations([
      [1, 2, 3, 4],
      [1, 10, 100, 1000],
      [2, 1, 1, 0],
      [5, 5, 5, 5],
    ]);

    expect(first?.[1]).toBeCloseTo(1, 12);
    expect(first?.[2]).toBeCloseTo(-0.9486833, 6);
    expect(first?.[3]).toBeNull();
  });

  it("refuses factors it cannot tell apart", () => {
    const factor = noise(1, 20);

    expect(
      regress([factor, factor.map((value) => 2 * value)], noise(2, 20)),
    ).toBeNull();
  });
});
