import { describe, expect, it } from "vitest";
import { toDecimal } from "../lib/decimal";
import { reserveGoal } from "./reserve";

const goal = (
  cash: Partial<{
    amount: string;
    reserveAmount: string | null;
    reservePercent: string | null;
  }> | null,
  overrides: Partial<Parameters<typeof reserveGoal>[0]> = {},
) =>
  reserveGoal({
    cash:
      cash === null
        ? null
        : { amount: "0", reserveAmount: null, reservePercent: null, ...cash },
    portfolioValue: toDecimal("250000"),
    displayCurrency: "BRL",
    usdBrlRate: "5",
    ...overrides,
  });

describe("reserveGoal", () => {
  it("does not guess a goal the user never set", () => {
    expect(goal(null)).toBeNull();
    expect(goal({ amount: "18300" })).toBeNull();
  });

  it("measures an amount against the cash held", () => {
    expect(goal({ amount: "18300", reserveAmount: "30000" })).toEqual({
      kind: "amount",
      goal: "30000.00",
      share: "0.12000000",
      missing: "11700.00",
      surplus: "0.00",
    });
  });

  it("follows the portfolio when the goal is a percentage", () => {
    expect(goal({ amount: "30000", reservePercent: "0.1" })).toMatchObject({
      kind: "percent",
      goal: "25000.00",
      missing: "0.00",
      surplus: "5000.00",
    });
  });

  it("remembers the percentage before anything is owned", () => {
    expect(
      goal({ reservePercent: "0.1" }, { portfolioValue: toDecimal("0") }),
    ).toMatchObject({ goal: "0.00", share: "0.10000000" });
  });

  it("shows a BRL goal in dollars, and nothing without a rate", () => {
    const usd = {
      displayCurrency: "USD" as const,
      portfolioValue: toDecimal("50000"),
    };

    expect(
      goal({ amount: "10000", reserveAmount: "30000" }, usd),
    ).toMatchObject({ goal: "6000.00", missing: "4000.00" });
    expect(
      goal({ reserveAmount: "30000" }, { ...usd, usdBrlRate: null }),
    ).toBeNull();
  });
});
