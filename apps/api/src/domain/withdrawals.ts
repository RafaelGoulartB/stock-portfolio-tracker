import { GOAL_MAX_YEARS } from "@portifolio-tracker/shared";
import {
  type Decimal,
  formatDecimal,
  mul,
  toDecimal,
  ZERO,
} from "../lib/decimal";
import { monthlyRate } from "./goals";

const ONE = toDecimal("1");
const CENT = toDecimal("0.01");

export type WithdrawalTrial = {
  startingValue: string;
  monthlyWithdrawal: string;
  /** Real return per year, after all costs. Negative returns are allowed here. */
  annualReturn: string;
  /** One additional proportional loss on the whole balance. */
  drop: string;
  years: number;
};

export type WithdrawalPath = {
  timing: "none" | "early" | "late";
  /** Number of consecutive months that can be paid in full. */
  fundedMonths: number;
  /** Only present if the requested payments can all be made. */
  finalBalance: string | null;
  /** Highest whole-cent payment under this specific path, allowing exhaustion. */
  monthlyLimit: string;
};

/**
 * Withdraw a fixed real amount at each month-end, starting from the same
 * capital on every path. The two shocks differ only in when they happen.
 * Once a payment cannot be made we stop instead of borrowing at the growth rate.
 */
export function compareWithdrawals(input: WithdrawalTrial): WithdrawalPath[] {
  const start = toDecimal(input.startingValue);
  const withdrawal = toDecimal(input.monthlyWithdrawal);
  const drop = toDecimal(input.drop);
  if (
    start < ZERO ||
    withdrawal < ZERO ||
    drop < ZERO ||
    drop > ONE ||
    !Number.isInteger(input.years) ||
    input.years < 1 ||
    input.years > GOAL_MAX_YEARS ||
    toDecimal(input.annualReturn) > toDecimal("0.2")
  )
    throw new RangeError("Invalid retirement scenario");

  const growth = ONE + monthlyRate(input.annualReturn);
  const months = 12 * input.years;

  function path(
    timing: WithdrawalPath["timing"],
    shockMonth: number | null,
  ): WithdrawalPath {
    const run = (payment: Decimal) => {
      let balance = start;
      for (let month = 0; month < months; month += 1) {
        if (month === shockMonth) balance = mul(balance, ONE - drop);
        balance = mul(balance, growth);
        if (payment > balance)
          return { fundedMonths: month, finalBalance: null };
        balance -= payment;
      }
      return { fundedMonths: months, finalBalance: balance };
    };

    // No fixed withdrawal can exceed the first month's available assets.
    // Lower payments preserve at least as much capital on every path.
    let low = 0n;
    let high = mul(start, growth) / CENT;
    while (low < high) {
      const middle = (low + high + 1n) / 2n;
      if (run(middle * CENT).fundedMonths === months) low = middle;
      else high = middle - 1n;
    }
    const { fundedMonths, finalBalance } = run(withdrawal);
    return {
      timing,
      fundedMonths,
      finalBalance:
        finalBalance === null ? null : formatDecimal(finalBalance, 2),
      monthlyLimit: formatDecimal(low * CENT, 2),
    };
  }
  return [path("none", null), path("early", 0), path("late", months - 12)];
}
