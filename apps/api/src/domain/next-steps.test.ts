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
    hasGoal: null,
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
        hasGoal: true,
      }),
    ).toEqual([]);
  });

  it("orders data, risk and quarterly work", () => {
    expect(
      steps({
        rows: [
          row("AAA3", { quoteMissing: true, marketValue: null }),
          row("BBB3", { plan: { status: "oversized", fill: "2.5" } }),
          row("CCC3", {
            plan: { reviewSuggested: true, priceSinceFairValue: "-0.3" },
          }),
        ],
        nextResults: [result("CCC3")],
        hasGoal: true,
      }).map((step) => step.kind),
    ).toEqual(["missing-quotes", "grade-results", "revalue"]);
  });

  it("keeps earnings work visible without overstating its portfolio share", () => {
    expect(
      steps({
        rows: [
          row("AAA3", { marketValue: null }),
          row("BBB3", { currentWeight: "1" }),
        ],
        nextResults: [result("BBB3")],
      }),
    ).toContainEqual({
      kind: "grade-results",
      items: [{ ticker: "BBB3", period: "2026Q3" }],
      weight: null,
    });
  });

  it("waits for all prices before suggesting a position size review", () => {
    const large = row("LARGE3", { plan: { status: "oversized", fill: "3" } });
    expect(
      steps({ rows: [large, row("AAA3", { marketValue: null })] }).map(
        (step) => step.kind,
      ),
    ).toEqual(["missing-quotes"]);
    expect(
      steps({ rows: [large, row("AAA3")] }).map((step) => step.kind),
    ).toEqual(["oversized"]);
  });

  it("suggests a goal only when the account is known to have none", () => {
    expect(steps({ hasGoal: null })).toEqual([]);
    expect(steps({ hasGoal: false })).toEqual([{ kind: "set-goal" }]);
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
