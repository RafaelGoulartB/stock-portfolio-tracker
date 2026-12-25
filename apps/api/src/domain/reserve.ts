import type { Currency } from "@portifolio-tracker/shared";
import {
  type Decimal,
  div,
  formatDecimal,
  mul,
  sub,
  toDecimal,
  ZERO,
} from "../lib/decimal";

const MONEY_PLACES = 2;
const RATIO_PLACES = 8;

export type Reserve = {
  kind: "amount" | "percent";
  /** The goal in the display currency. */
  goal: string;
  /** The goal as a share of the whole portfolio, cash included. */
  share: string;
  /** What is still missing, never negative. */
  missing: string;
  /** Cash above the goal, free to invest. */
  surplus: string;
};

/**
 * The stored reserve goal in today's money. `null` when the user has not set
 * one, or when a BRL amount cannot be shown in dollars for lack of a rate:
 * an unknown goal must not read as zero.
 */
export function reserveGoal(input: {
  cash: {
    amount: string;
    reserveAmount: string | null;
    reservePercent: string | null;
  } | null;
  /** Whole portfolio, cash included, in the display currency. */
  portfolioValue: Decimal;
  displayCurrency: Currency;
  usdBrlRate: string | null;
}): Reserve | null {
  const { cash, portfolioValue } = input;
  if (cash === null) return null;

  const inDisplay = (brl: string): Decimal | null =>
    input.displayCurrency === "BRL"
      ? toDecimal(brl)
      : input.usdBrlRate === null
        ? null
        : div(toDecimal(brl), toDecimal(input.usdBrlRate));
  const held = inDisplay(cash.amount);
  const goal =
    cash.reserveAmount !== null
      ? inDisplay(cash.reserveAmount)
      : cash.reservePercent !== null
        ? mul(portfolioValue, toDecimal(cash.reservePercent))
        : null;

  if (held === null || goal === null) return null;

  const difference = sub(goal, held);

  return {
    kind: cash.reserveAmount !== null ? "amount" : "percent",
    goal: formatDecimal(goal, MONEY_PLACES),
    // The stored percentage itself, which also holds for an empty portfolio.
    share:
      cash.reserveAmount === null && cash.reservePercent !== null
        ? formatDecimal(toDecimal(cash.reservePercent), RATIO_PLACES)
        : formatDecimal(
            portfolioValue > ZERO ? div(goal, portfolioValue) : ZERO,
            RATIO_PLACES,
          ),
    missing: formatDecimal(difference > ZERO ? difference : ZERO, MONEY_PLACES),
    surplus: formatDecimal(
      difference < ZERO ? sub(ZERO, difference) : ZERO,
      MONEY_PLACES,
    ),
  };
}
