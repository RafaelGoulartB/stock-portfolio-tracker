import type { AllocationRow } from "@portifolio-tracker/shared";
import { describe, expect, it } from "vitest";
import { type NextStepsInput, nextSteps } from "./next-steps";

const TODAY = "2026-12-24";

function row(
  ticker: string,
  overrides: Partial<Omit<AllocationRow, "plan">> & {
    plan?: Partial<AllocationRow["plan"]>;
  } = {},
): AllocationRow {
  const { plan, ...rest } = overrides;

  return {
    ticker,
    assetClass: "stock_br",
    currency: "BRL",
    displayCurrency: "BRL",
    tracked: true,
    hasPosition: true,
    quantity: "1",
    averagePrice: "10",
    marketPrice: "10",
    convertedMarketPrice: "10",
    marketValue: "10",
    unrealizedPnl: "0",
    unrealizedPnlPercent: "0",
    totalResult: "0",
    currentWeight: "0.02",
    targetWeight: "0.03",
    fairValue: null,
    fairValuePeriod: null,
    fairValueRef: null,
    discount: null,
    valueSource: "quote",
    manualPrice: null,
    executionPrice: "10",
    executionFxApplied: false,
    averageGrade: null,
    gradedQuarters: 0,
    lastContributionAt: null,
    valuationRef: null,
    markColor: null,
    sortOrder: 0,
    quoteMissing: false,
    reviews: [],
    ...rest,
    plan: {
      status: "below",
      weight: "0.02",
      target: "0.03",
      fill: "0.66666666",
      gap: "0.01",
      pause: null,
      yearChange: null,
      priceSinceFairValue: null,
      reviewSuggested: false,
      ...plan,
    },
  };
}

function steps(overrides: Partial<NextStepsInput>) {
  return nextSteps({
    rows: [],
    nextResults: [],
    contribution: null,
    today: TODAY,
    ...overrides,
  });
}

const result = (ticker: string) => ({
  ticker,
  date: "2027-02-01",
  period: null,
  source: "yahoo" as const,
  estimated: false,
});

describe("nextSteps", () => {
  it("is empty when nothing needs attention", () => {
    expect(
      steps({
        rows: [row("VOO")],
        contribution: { currency: "BRL", planned: "5000", done: "5000" },
      }),
    ).toEqual([]);
  });

  it("orders data, risk, contribution and quarterly work", () => {
    expect(
      steps({
        rows: [
          row("AAA3", { quoteMissing: true }),
          row("BBB3", { plan: { status: "oversized", fill: "2.5" } }),
          row("CCC3", {
            plan: { reviewSuggested: true, priceSinceFairValue: "-0.3" },
          }),
        ],
        nextResults: [result("CCC3")],
        contribution: { currency: "BRL", planned: "5000", done: "0" },
      }).map((step) => step.kind),
    ).toEqual([
      "missing-quotes",
      "oversized",
      "contribute",
      "grade-results",
      "revalue",
    ]);
  });

  it("asks for the part of the planned contribution still missing", () => {
    expect(
      steps({
        contribution: { currency: "BRL", planned: "5000", done: "1200.50" },
      }),
    ).toEqual([
      {
        kind: "contribute",
        currency: "BRL",
        planned: "5000",
        done: "1200.50",
        remaining: "3799.50",
      },
    ]);
  });

  it("adds back what net sales took out this month", () => {
    expect(
      steps({
        contribution: { currency: "BRL", planned: "1000", done: "-500.00" },
      }),
    ).toMatchObject([{ remaining: "1500.00" }]);
  });

  it("suggests a goal only when the account is known to have none", () => {
    expect(steps({ contribution: null })).toEqual([]);
    expect(
      steps({ contribution: { currency: "BRL", planned: null, done: "0" } }),
    ).toEqual([{ kind: "set-goal" }]);
  });

  it("never asks for a grade while the results calendar is unknown", () => {
    expect(steps({ rows: [row("ITUB3")], nextResults: null })).toEqual([]);
  });

  it("lists ungraded results by position size and skips watch-only names", () => {
    expect(
      steps({
        rows: [
          row("SMALL3", { currentWeight: "0.01" }),
          row("LARGE3", { currentWeight: "0.04" }),
          row("IDEA3", { hasPosition: false, currentWeight: "0" }),
        ],
        nextResults: ["SMALL3", "LARGE3", "IDEA3"].map(result),
      }),
    ).toEqual([
      {
        kind: "grade-results",
        items: [
          { ticker: "LARGE3", period: "2026Q3" },
          { ticker: "SMALL3", period: "2026Q3" },
        ],
        weight: "0.05000000",
      },
    ]);
  });

  it("ranks stale fair values by the size of the move, either way", () => {
    const stale = (ticker: string, change: string) =>
      row(ticker, {
        plan: { reviewSuggested: true, priceSinceFairValue: change },
      });

    expect(
      steps({ rows: [stale("UP3", "0.28"), stale("DOWN3", "-0.41")] }),
    ).toEqual([
      {
        kind: "revalue",
        items: [
          { ticker: "DOWN3", change: "-0.41" },
          { ticker: "UP3", change: "0.28" },
        ],
      },
    ]);
  });

  it("asks to check a thesis only where the plan still wants money", () => {
    const fallen = (
      ticker: string,
      change: string,
      status: "below" | "above",
    ) =>
      row(ticker, {
        plan: { status, pause: { reason: "deep-fall", change } },
      });

    expect(
      steps({
        rows: [
          fallen("INTR", "-0.51", "above"),
          fallen("VULC3", "-0.55", "below"),
          fallen("VIVA3", "-0.56", "below"),
        ],
      }),
    ).toEqual([
      {
        kind: "check-thesis",
        items: [
          { ticker: "VIVA3", change: "-0.56" },
          { ticker: "VULC3", change: "-0.55" },
        ],
      },
    ]);
  });

  it("does not treat cash as a holding", () => {
    expect(
      steps({
        rows: [row("CASH", { currentWeight: "0.4", assetClass: "cash" })],
      }),
    ).toEqual([]);
  });
});
