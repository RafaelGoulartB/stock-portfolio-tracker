import { describe, expect, it } from "vitest";
import { formatDecimal, mul, toDecimal } from "../lib/decimal";
import {
  addMonths,
  contributionDifference,
  contributionEstimate,
  contributionHistory,
  goalTargetValue,
  monthlyBudget,
  monthlyRate,
  monthsBetween,
  projectGoal,
  remainingMonthlyContribution,
} from "./goals";
import type { ConsolidationInput } from "./positions";

let sequence = 0;

function tx(
  partial: Partial<ConsolidationInput> & Pick<ConsolidationInput, "side">,
): ConsolidationInput {
  sequence += 1;

  return {
    ticker: "ACME",
    assetClass: "stock_br",
    currency: "BRL",
    quantity: "10",
    price: "100",
    fees: "0",
    tradedAt: "2026-01-15",
    createdAt: new Date(Date.UTC(2026, 0, 15, 0, 0, sequence)),
    ...partial,
  };
}

describe("month arithmetic", () => {
  it("shifts and measures across year boundaries", () => {
    expect(addMonths("2026-11", 3)).toBe("2027-02");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(monthsBetween("2026-10", "2028-01")).toBe(15);
    expect(monthsBetween("2026-10", "2026-08")).toBe(-2);
  });
});

describe("remainingMonthlyContribution", () => {
  const remaining = (
    planned: string | null,
    currentMonth: string,
    currentMonthIncomplete = false,
  ) =>
    remainingMonthlyContribution(planned, {
      currentMonth,
      currentMonthIncomplete,
    });
  it("keeps the savings plan separate from cash withdrawals and net sales", () => {
    expect(remaining("5000", "1200.50")).toBe("3799.50");
    expect(remaining("1000", "-500")).toBe("1000.00");
    expect(remaining("1000", "1000")).toBe("0.00");
    expect(remaining("1000", "1200")).toBe("0.00");
    expect(remaining("90071992547409.91", "90071992547409.90")).toBe("0.01");
  });
  it("does not invent a positive plan or use a partial month's total", () => {
    expect(remaining(null, "0")).toBeNull();
    expect(remaining("0", "0")).toBeNull();
    expect(remaining("1000", "500", true)).toBeNull();
  });
});

describe("statement reconciliation", () => {
  const input = {
    today: "2026-04-20",
    transactions: [tx({ side: "buy", tradedAt: "2026-04-05", price: "5000" })],
    displayCurrency: "BRL" as const,
    usdBrlRate: "5",
  };
  const adjustment = {
    month: "2026-04",
    currency: "BRL" as const,
    revision: "test",
    note: "Imported balance",
    usdBrlRate: null,
    amount: "-49800",
  };

  it("removes an opening balance from the budget without hiding later contributions", () => {
    const estimate = contributionEstimate(input, "2026-04");
    expect(estimate).toBe("50000.00");
    expect(contributionDifference("200", "50000")).toBe("-49800.00");
    const result = contributionHistory({
      ...input,
      adjustments: [adjustment],
      transactions: [
        ...input.transactions,
        tx({
          side: "buy",
          tradedAt: "2026-04-09",
          quantity: "2",
          fees: "1.25",
        }),
      ],
    });
    expect(result.currentMonth).toBe("401.25");
    expect(result.adjustments[0]).toMatchObject({
      estimate: "50201.25",
      converted: "401.25",
      net: "401.25",
    });
    expect(remainingMonthlyContribution("2000", result)).toBe("1598.75");
  });

  it("counts corrections on otherwise empty months, in completed totals and not before their date", () => {
    const result = contributionHistory({
      ...input,
      adjustments: [
        { ...adjustment, month: "2026-01", amount: "1500" },
        { ...adjustment, month: "2026-02", amount: "-100" },
        { ...adjustment, month: "2026-05", amount: "500" },
      ],
    });
    expect(result.years).toEqual([{ year: 2026, amount: "51400.00" }]);
    expect(result.recent).toEqual({
      months: 3,
      total: "1400.00",
      monthlyAverage: "466.67",
      monthsWithContribution: 1,
    });
    expect(result.adjustments).toHaveLength(2);
  });

  it("uses the saved rate, then a flagged fallback, and withholds a partial amount", () => {
    const usd = { ...adjustment, amount: "-120", currency: "USD" as const };
    const dollars = {
      ...input,
      transactions: [
        tx({
          side: "buy",
          tradedAt: "2026-04-05",
          currency: "USD",
          usdBrlRate: "5",
          price: "1000",
        }),
      ],
    };
    const withRate = contributionHistory({
      ...dollars,
      adjustments: [{ ...usd, usdBrlRate: "6.1" }],
    });
    // 10,000 - 120 USD reconciled at 6.1, independent of individual trade rates.
    expect(withRate.currentMonth).toBe("60268.00");
    expect(withRate.estimatedMonths).toEqual([]);
    const fallback = contributionHistory({ ...dollars, adjustments: [usd] });
    expect(fallback.currentMonth).toBe("49400.00");
    expect(fallback.estimatedMonths).toEqual(["2026-04"]);
    const missing = contributionHistory({
      ...input,
      usdBrlRate: null,
      adjustments: [usd],
    });
    expect(missing.adjustments[0]?.converted).toBeNull();
    expect(missing.currentMonthIncomplete).toBe(true);
    expect(remainingMonthlyContribution("100000", missing)).toBeNull();
    expect(
      contributionEstimate(
        { ...input, usdBrlRate: null, displayCurrency: "USD" },
        "2026-04",
      ),
    ).toBeNull();
  });

  it("does not reopen a BRL savings budget after switching display currency", () => {
    const goal = { currency: "BRL" as const, monthlyContribution: "5000" };
    const mixed = {
      ...input,
      displayCurrency: "USD" as const,
      transactions: [
        tx({
          side: "buy",
          tradedAt: "2026-04-05",
          currency: "USD",
          price: "400",
          quantity: "1.2181",
          fees: "1.15",
          usdBrlRate: "5.2",
        }),
      ],
      cashMovements: [
        { appliedOn: "2026-04-05", amountBrl: "2460.37", usdBrlRate: "5" },
      ],
    };
    const history = contributionHistory(mixed);
    expect(history.currentMonth).toBe("980.46");
    expect(monthlyBudget(mixed, history, goal)).toMatchObject({
      nativeAmount: "5000.00",
      amount: "1000.00",
      remaining: "0.00",
    });
    const checked = {
      ...mixed,
      adjustments: [{ ...adjustment, amount: "-1200", usdBrlRate: "5" }],
    };
    const corrected = contributionHistory(checked);
    expect(corrected.currentMonth).toBe("760.00");
    expect(monthlyBudget(checked, corrected, goal)).toMatchObject({
      nativeAmount: "3800.00",
      remaining: "240.00",
    });
    const later = { ...checked, usdBrlRate: "4" };
    const then = contributionHistory(later);
    expect(then.currentMonth).toBe("760.00");
    expect(monthlyBudget(later, then, goal)).toMatchObject({
      nativeAmount: "3800.00",
      remaining: "300.00",
    });
  });

  it("uses the shown cent subtotal even when a partly converted cent changes sign", () => {
    const result = contributionHistory({
      ...input,
      transactions: [],
      displayCurrency: "USD",
      cashMovements: [
        { amountBrl: "0.01", appliedOn: "2026-04-02", usdBrlRate: "2" },
      ],
      adjustments: [{ ...adjustment, currency: "USD", amount: "-0.01" }],
    });
    expect(result.currentMonth).toBe("0.00");
    expect(result.adjustments[0]?.estimate).toBe("0.01");
    expect(
      contributionDifference("90071992547409.91", "90071992547409.90"),
    ).toBe("0.01");
  });
});

describe("contributionHistory", () => {
  const today = "2026-04-10";

  it("offsets reinvested cash exactly once, at its recorded exchange rate", () => {
    const movements = [
      { appliedOn: "2026-03-12", amountBrl: "600", usdBrlRate: "6" },
      { appliedOn: "2026-04-04", amountBrl: "-500", usdBrlRate: "5" },
      { appliedOn: "2026-04-30", amountBrl: "3000", usdBrlRate: "6" },
    ];
    const result = contributionHistory({
      transactions: [
        tx({ side: "buy", tradedAt: "2026-04-04", usdBrlRate: "5" }),
      ],
      cashMovements: movements,
      displayCurrency: "USD",
      usdBrlRate: "7",
      today,
    });
    expect(result.months).toEqual([
      { key: "2026-03", amount: "100.00" },
      { key: "2026-04", amount: "100.00" },
    ]);
    expect(result.recent.total).toBe("100.00");
    expect(result.years).toEqual([{ year: 2026, amount: "200.00" }]);
  });

  it("flags estimated or missing cash conversion without inventing a rate", () => {
    const input = {
      transactions: [],
      cashMovements: [
        { appliedOn: "2026-04-05", amountBrl: "500", usdBrlRate: null },
      ],
      displayCurrency: "USD" as const,
      today,
    };
    expect(contributionHistory({ ...input, usdBrlRate: null })).toMatchObject({
      currentMonthIncomplete: true,
      unconvertedCash: 1,
      months: [],
    });
    expect(contributionHistory({ ...input, usdBrlRate: "5" })).toMatchObject({
      currentMonthIncomplete: false,
      approximatedCash: 1,
      currentMonthEstimated: true,
      currentMonth: "100.00",
    });
  });

  it("isolates FX uncertainty to the month that needs the missing rate", () => {
    const input = {
      transactions: [
        tx({ side: "buy", currency: "USD", tradedAt: "2026-04-01" }),
      ],
      displayCurrency: "BRL" as const,
      today,
    };
    expect(contributionHistory({ ...input, usdBrlRate: null })).toMatchObject({
      currentMonthIncomplete: true,
      currentMonthEstimated: false,
    });
    expect(contributionHistory({ ...input, usdBrlRate: "5" })).toMatchObject({
      currentMonthIncomplete: false,
      currentMonthEstimated: true,
    });
    expect(
      contributionHistory({ ...input, usdBrlRate: "5", today: "2026-05-01" }),
    ).toMatchObject({
      currentMonthIncomplete: false,
      currentMonthEstimated: false,
    });
  });

  it("nets buys with fees against sale proceeds, month by month", () => {
    const history = contributionHistory({
      transactions: [
        tx({ side: "buy", tradedAt: "2026-01-05", fees: "5" }),
        tx({ side: "buy", tradedAt: "2026-01-20", quantity: "5" }),
        tx({
          side: "sell",
          tradedAt: "2026-03-02",
          quantity: "2",
          price: "150",
          fees: "1",
        }),
        tx({ side: "buy", tradedAt: "2026-04-01", quantity: "1" }),
      ],
      displayCurrency: "BRL",
      usdBrlRate: null,
      today,
    });

    expect(history.months).toEqual([
      { key: "2026-01", amount: "1505.00" },
      // A month without trades is still a month without contributions.
      { key: "2026-02", amount: "0.00" },
      { key: "2026-03", amount: "-299.00" },
      { key: "2026-04", amount: "100.00" },
    ]);
    expect(history.currentMonth).toBe("100.00");
    // The running month is not complete, so it stays out of the average.
    expect(history.recent).toEqual({
      months: 3,
      total: "1206.00",
      monthlyAverage: "402.00",
      monthsWithContribution: 1,
    });
    expect(history.years).toEqual([{ year: 2026, amount: "1306.00" }]);
  });

  it("averages only the last twelve complete months", () => {
    const transactions = Array.from({ length: 14 }, (_, index) =>
      tx({
        side: "buy",
        tradedAt: `${addMonths("2025-02", index)}-10`,
        quantity: String(index + 1),
      }),
    );
    const history = contributionHistory({
      transactions,
      displayCurrency: "BRL",
      usdBrlRate: null,
      today,
    });

    // 2025-04 … 2026-03 hold quantities 3 … 14 at 100 each.
    expect(history.recent.months).toBe(12);
    expect(history.recent.total).toBe("10200.00");
    expect(history.recent.monthlyAverage).toBe("850.00");
    expect(history.years).toEqual([
      { year: 2025, amount: "6600.00" },
      { year: 2026, amount: "3900.00" },
    ]);
  });

  it("converts foreign trades at their own rate, else today's", () => {
    const history = contributionHistory({
      transactions: [
        tx({
          side: "buy",
          ticker: "AAPL",
          currency: "USD",
          assetClass: "stock_us",
          quantity: "1",
          price: "100",
          usdBrlRate: "5",
          tradedAt: "2026-03-10",
        }),
        tx({
          side: "buy",
          ticker: "AAPL",
          currency: "USD",
          assetClass: "stock_us",
          quantity: "1",
          price: "100",
          tradedAt: "2026-03-11",
        }),
      ],
      displayCurrency: "BRL",
      usdBrlRate: "6",
      today,
    });

    expect(history.months.at(0)).toEqual({ key: "2026-03", amount: "1100.00" });
    expect(history.approximatedTrades).toBe(1);
    expect(history.unconvertedTrades).toBe(0);
  });

  it("leaves out a foreign trade no rate can convert, and says so", () => {
    const history = contributionHistory({
      transactions: [
        tx({ side: "buy", tradedAt: "2026-03-10" }),
        tx({
          side: "buy",
          currency: "USD",
          assetClass: "stock_us",
          tradedAt: "2026-03-11",
        }),
      ],
      displayCurrency: "BRL",
      usdBrlRate: null,
      today,
    });

    expect(history.months.at(0)?.amount).toBe("1000.00");
    expect(history.unconvertedTrades).toBe(1);
  });

  it("has no months and no average for an empty ledger", () => {
    const history = contributionHistory({
      transactions: [],
      displayCurrency: "USD",
      usdBrlRate: null,
      today,
    });

    expect(history.months).toEqual([]);
    expect(history.recent.monthlyAverage).toBeNull();
    expect(history.currentMonth).toBe("0.00");
  });
});

describe("goalTargetValue", () => {
  it("turns a monthly income into the value that pays it", () => {
    expect(goalTargetValue("income", "10000", "0.04")).toBe("3000000.00");
  });

  it("keeps a value goal as stated", () => {
    expect(goalTargetValue("value", "500000", "0.04")).toBe("500000.00");
  });
});

describe("monthlyRate", () => {
  it("is the twelfth root of the yearly growth", () => {
    expect(monthlyRate("0.04")).toBe(toDecimal("0.00327374"));
    expect(monthlyRate("0")).toBe(0n);
  });
});

describe("projectGoal", () => {
  const scenarios = [
    { scenario: "conservative" as const, annualReturn: "0" },
    { scenario: "base" as const, annualReturn: "0.04" },
    { scenario: "optimistic" as const, annualReturn: "0.06" },
  ];

  it("accumulates contributions month by month", () => {
    const projection = projectGoal({
      currentValue: "0",
      monthlyContribution: "1000",
      targetValue: "12000",
      withdrawalRate: "0.04",
      scenarios,
      targetMonth: "2028-10",
      currentMonth: "2026-10",
    });
    const flat = projection.scenarios[0];

    expect(flat.monthsToTarget).toBe(12);
    expect(flat.reachMonth).toBe("2027-10");
    expect(flat.valueAtTargetMonth).toBe("24000.00");
    expect(flat.requiredMonthlyContribution).toBe("500.00");
    expect(flat.onTrack).toBe(true);
    expect(flat.points.slice(0, 3)).toEqual([
      { month: "2026-10", value: "0.00" },
      { month: "2027-10", value: "12000.00" },
      { month: "2028-10", value: "24000.00" },
    ]);
    // Growth only helps: higher returns reach the goal no later.
    expect(projection.scenarios[1].monthsToTarget).toBeLessThanOrEqual(12);
    expect(projection.progress).toBe("0.000000");
  });

  it("derives today's hypothetical withdrawal and the progress", () => {
    const projection = projectGoal({
      currentValue: "1500000",
      monthlyContribution: "0",
      targetValue: "3000000",
      withdrawalRate: "0.04",
      scenarios,
      targetMonth: null,
      currentMonth: "2026-10",
    });

    expect(projection.targetMonthlyWithdrawal).toBe("10000.00");
    expect(projection.currentMonthlyWithdrawal).toBe("5000.00");
    expect(projection.progress).toBe("0.500000");
    expect(projection.monthsToTargetMonth).toBeNull();
    expect(projection.scenarios[0].monthsToTarget).toBeNull();
    // 4% a year doubles the value in a little under 18 years.
    expect(projection.scenarios[1].monthsToTarget).toBe(213);
    expect(projection.scenarios[1].onTrack).toBeNull();
    expect(projection.scenarios[1].requiredMonthlyContribution).toBeNull();
  });

  it("asks for a contribution that lands exactly on the target month", () => {
    const first = projectGoal({
      currentValue: "100000",
      monthlyContribution: "0",
      targetValue: "1000000",
      withdrawalRate: "0.04",
      scenarios,
      targetMonth: "2046-10",
      currentMonth: "2026-10",
    });
    const required = first.scenarios[1].requiredMonthlyContribution;

    expect(required).not.toBeNull();
    expect(first.scenarios[1].onTrack).toBe(false);

    const funded = projectGoal({
      currentValue: "100000",
      monthlyContribution: required as string,
      targetValue: "1000000",
      withdrawalRate: "0.04",
      scenarios,
      targetMonth: "2046-10",
      currentMonth: "2026-10",
    });
    const value = Number(funded.scenarios[1].valueAtTargetMonth);

    // Rounded to cents per month, so it lands within a few reais.
    expect(Math.abs(value - 1_000_000)).toBeLessThan(5);
  });

  const smallGoal = {
    currentValue: "0",
    monthlyContribution: "33.33",
    targetValue: "100",
    withdrawalRate: "0.04",
    scenarios,
    targetMonth: "2027-01",
    currentMonth: "2026-10",
  };

  it("rounds payments up to the first affordable cent and replays the full pause", () => {
    expect(projectGoal(smallGoal).scenarios[0]).toMatchObject({
      requiredMonthlyContribution: "33.34",
      valueAtTargetMonth: "99.99",
      onTrack: false,
    });
    const paused = projectGoal({ ...smallGoal, pauseMonths: 2 });
    expect(paused.scenarios[0]).toMatchObject({
      requiredMonthlyContribution: "100.00",
      valueAtTargetMonth: "33.33",
      reachMonth: "2027-04",
      monthsToTarget: 6,
    });
    expect(
      projectGoal({ ...smallGoal, pauseMonths: 4 }).scenarios[0],
    ).toMatchObject({
      requiredMonthlyContribution: null,
      valueAtTargetMonth: "0.00",
      onTrack: false,
    });
    expect(
      projectGoal({ ...smallGoal, currentValue: "99.50", pauseMonths: 3 })
        .scenarios[1],
    ).toMatchObject({ requiredMonthlyContribution: "0.00", onTrack: true });
  });

  it("can reach a goal today and fall short at the deadline", () => {
    const assumptions = {
      ...smallGoal,
      currentValue: "100",
      monthlyContribution: "0",
      targetMonth: "2027-10",
      scenarios: [{ scenario: "base" as const, annualReturn: "-0.12" }],
    };
    const path = projectGoal(assumptions).scenarios[0];
    expect(path).toMatchObject({
      reachMonth: assumptions.currentMonth,
      monthsToTarget: 0,
      onTrack: false,
      valueAtTargetMonth: "88.00",
      requiredMonthlyContribution: "1.06",
    });
    expect(
      projectGoal({ ...assumptions, monthlyContribution: "1.06" }).scenarios[0]
        .onTrack,
    ).toBe(true);
    expect(
      projectGoal({ ...assumptions, monthlyContribution: "1.05" }).scenarios[0]
        .onTrack,
    ).toBe(false);
    expect(
      projectGoal({ ...assumptions, pauseMonths: 12 }).scenarios[0]
        .requiredMonthlyContribution,
    ).toBeNull();
    expect(
      projectGoal({ ...assumptions, currentValue: "120" }).scenarios[0]
        .requiredMonthlyContribution,
    ).toBe("0.00");
  });

  it.each([
    [0, "-0.00000007", "2031-01", "1500.17"],
    [7, "-0.03", "2046-10", "1800000"],
    [11, "-0.2", "2086-10", "98765432100000.97"],
    [0, "-1", "2027-10", "300.03"],
    [0, "0.00000007", "2031-01", "1500.17"],
    [7, "0.04", "2046-10", "1800000"],
    [11, "0.2", "2086-10", "98765432100000.97"],
  ] as const)(
    "finds the minimum payment after a %i month pause at %s",
    (pauseMonths, annualReturn, targetMonth, targetValue) => {
      const input = {
        ...smallGoal,
        currentValue: "12.99",
        pauseMonths,
        targetMonth,
        targetValue,
        scenarios: [{ scenario: "base" as const, annualReturn }],
      };
      const needed =
        projectGoal(input).scenarios[0].requiredMonthlyContribution;
      expect(needed).not.toBeNull();
      const replay = (payment: string) =>
        projectGoal({ ...input, monthlyContribution: payment }).scenarios[0]
          .onTrack;
      expect(replay(needed as string)).toBe(true);
      expect(
        replay(
          formatDecimal(toDecimal(needed as string) - toDecimal("0.01"), 2),
        ),
      ).toBe(false);
    },
  );

  it("replays cent boundaries at every horizon, including targets within one ledger unit", () => {
    for (const months of [1, 2, 7, 12, 36, 121, 240, 480, 719, 720]) {
      for (const annualReturn of [
        "-1",
        "-0.21",
        "-0.00000007",
        "0",
        "0.00000007",
        "0.03999",
        "0.2",
      ]) {
        const input = {
          ...smallGoal,
          currentValue: "0.01",
          monthlyContribution: "5.00",
          targetMonth: addMonths(smallGoal.currentMonth, months),
          scenarios: [{ scenario: "base" as const, annualReturn }],
        };
        const rate = monthlyRate(annualReturn);
        let balance = toDecimal(input.currentValue);
        for (let month = 0; month < months; month += 1) {
          balance =
            mul(balance, toDecimal("1") + rate) +
            toDecimal(input.monthlyContribution);
        }
        const atBoundary = (offset: bigint) =>
          projectGoal({
            ...input,
            targetValue: formatDecimal(balance + offset),
          }).scenarios[0].requiredMonthlyContribution;
        expect(atBoundary(0n)).toBe("5.00");
        expect(atBoundary(1n)).toBe("5.01");
      }
    }
  });

  it("does not classify dates beyond the model horizon or accept invalid pauses", () => {
    expect(
      projectGoal({ ...smallGoal, targetMonth: "2086-11" }).scenarios[0],
    ).toMatchObject({
      onTrack: null,
      valueAtTargetMonth: null,
      requiredMonthlyContribution: null,
    });
    for (const pauseMonths of [-1, 1.5, 721]) {
      expect(() => projectGoal({ ...smallGoal, pauseMonths })).toThrow(
        RangeError,
      );
    }
  });

  it("needs nothing more once growth alone reaches the goal", () => {
    const projection = projectGoal({
      currentValue: "900000",
      monthlyContribution: "0",
      targetValue: "1000000",
      withdrawalRate: "0.04",
      scenarios,
      targetMonth: "2036-10",
      currentMonth: "2026-10",
    });

    expect(projection.scenarios[2].requiredMonthlyContribution).toBe("0.00");
    expect(projection.scenarios[2].onTrack).toBe(true);
  });

  it("reports a goal already reached at month zero", () => {
    const projection = projectGoal({
      currentValue: "200000",
      monthlyContribution: "1000",
      targetValue: "100000",
      withdrawalRate: "0.04",
      scenarios,
      targetMonth: null,
      currentMonth: "2026-10",
    });

    expect(projection.scenarios.map((entry) => entry.monthsToTarget)).toEqual([
      0, 0, 0,
    ]);
    expect(projection.progress).toBe("2.000000");
    expect(projection.horizonMonths).toBe(132);
  });

  it("keeps an unreachable goal unreached with a bounded horizon", () => {
    const projection = projectGoal({
      currentValue: "1",
      monthlyContribution: "0",
      targetValue: "1000000",
      withdrawalRate: "0.04",
      scenarios: [{ scenario: "base", annualReturn: "0" }],
      targetMonth: null,
      currentMonth: "2026-10",
    });

    expect(projection.scenarios[0].reachMonth).toBeNull();
    expect(projection.horizonMonths).toBe(372);
    expect(projection.scenarios[0].points).toHaveLength(32);
  });

  it("leaves a target month in the past without a required contribution", () => {
    const projection = projectGoal({
      currentValue: "1000",
      monthlyContribution: "100",
      targetValue: "100000",
      withdrawalRate: "0.04",
      scenarios,
      targetMonth: "2026-01",
      currentMonth: "2026-10",
    });

    expect(projection.monthsToTargetMonth).toBe(-9);
    expect(projection.scenarios[1].requiredMonthlyContribution).toBeNull();
    expect(projection.scenarios[1].onTrack).toBe(false);
  });
});
