import {
  type AssetClass,
  BR_STOCK_SALE_EXEMPTION_BRL,
  CONTRIBUTION_POLICY,
  type Currency,
} from "@portifolio-tracker/shared";
import {
  add,
  type Decimal,
  div,
  formatDecimal,
  mul,
  SCALE,
  sub,
  toDecimal,
  ZERO,
} from "../lib/decimal";
import type { ConsolidationInput } from "./positions";
import { taxKindOf } from "./tax-kind";

const MONEY_PLACES = 2;
const RATIO_PLACES = 8;
const UNIT = 10n ** BigInt(SCALE);

/**
 * Whether a sale can use the monthly R$ 20 mil exemption. It covers shares
 * only: units (`BPAC11`) and BDRs booked as Brazilian stocks are taxed from
 * the first real, exactly as the income tax report treats them.
 */
export function isExemptEquity(
  ticker: string,
  assetClass: AssetClass,
  currency: Currency,
): boolean {
  return taxKindOf(ticker, assetClass, currency) === "stock";
}

/**
 * Gross BRL sales of exemption-eligible equities in `today`'s calendar month.
 * The exemption is on the month's total sales, so every earlier sale in the
 * month shrinks what is still tax-free.
 */
export function exemptSalesInMonth(
  transactions: readonly ConsolidationInput[],
  today: string,
): string {
  const month = today.slice(0, 7);
  let total = ZERO;

  for (const entry of transactions) {
    if (entry.side !== "sell" || !entry.tradedAt.startsWith(month)) continue;
    if (!isExemptEquity(entry.ticker, entry.assetClass, entry.currency))
      continue;
    total = add(total, mul(toDecimal(entry.quantity), toDecimal(entry.price)));
  }

  return formatDecimal(total, MONEY_PLACES);
}

export type TrimRow = {
  ticker: string;
  assetClass: AssetClass;
  currency: Currency;
  quantity: string;
  /** Display-currency market value, `null` without a price. */
  marketValue: string | null;
  /** Native price of one unit; the exemption is measured with it. */
  marketPrice: string | null;
  /** Native open result; its sign decides whether a sale has a gain to tax. */
  unrealizedPnl: string | null;
  /** Target as a share of the portfolio (`PlanPosition.target`). */
  target: string | null;
  /** `weight / target` (`PlanPosition.fill`). */
  fill: string | null;
  /** Decimal places its units trade in; `0` is whole units only. */
  unitPlaces: number;
};

/**
 * - `exempt` — fits the monthly exemption of Brazilian shares.
 * - `no-gain` — the position is at a loss, so there is no gain to tax.
 * - `taxed` — any gain is taxed.
 */
export type TrimTax = "exempt" | "no-gain" | "taxed";

export type Trim = {
  ticker: string;
  currency: Currency;
  units: string;
  /** Display-currency proceeds before costs and taxes. */
  amount: string;
  fillBefore: string;
  fillAfter: string;
  tax: TrimTax;
  /** True when the exemption left room for only part of the excess. */
  partial: boolean;
};

export type Dilution = {
  ticker: string;
  /** Required net growth outside this holding, rounded up to cents. */
  amount: string;
  /** Minimum whole deposits of the chosen size, or unknown without a budget. */
  months: string | null;
  fillBefore: string;
  weight: string;
  destination: string;
};

export type TrimPlan = {
  withoutSales: Dilution[];
  trims: Trim[];
  /** Exempt sales still planned for this month, in the display currency. */
  room: string | null;
  soldThisMonth: string | null;
};

function ceilPositive(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

/**
 * What selling oversized positions back toward the plan would look like.
 *
 * Compare two paths for a holding above `trimAbove` times its target. It
 * would go back to `trimTo` times. Brazilian shares are fitted, most
 * oversized first, inside what is left of the month's exemption, with a
 * margin because passing the limit by one cent taxes the whole month.
 */
export function planTrims(input: {
  rows: readonly TrimRow[];
  /** Whole portfolio in the display currency, cash included. */
  portfolioValue: string;
  /** In the same display currency as the portfolio. */
  monthlyContribution?: string | null;
  displayCurrency: Currency;
  usdBrlRate: string | null;
  /** Gross BRL sales of exempt shares already made this month. */
  soldThisMonthBrl: string;
}): TrimPlan {
  const portfolio = toDecimal(input.portfolioValue);
  const inDisplay = (brl: Decimal): Decimal | null =>
    input.displayCurrency === "BRL"
      ? brl
      : input.usdBrlRate === null
        ? null
        : div(brl, toDecimal(input.usdBrlRate));
  // The exemption is a BRL limit on BRL sales, so it is spent in BRL. Going
  // through a converted, rounded price could pass it by a cent.
  const usable = sub(
    sub(
      toDecimal(BR_STOCK_SALE_EXEMPTION_BRL),
      toDecimal(CONTRIBUTION_POLICY.exemptionMarginBrl),
    ),
    toDecimal(input.soldThisMonthBrl),
  );
  let leftBrl = usable > ZERO ? usable : ZERO;
  const room = inDisplay(leftBrl);

  const oversized = input.rows
    .filter(
      (row) =>
        row.fill !== null &&
        toDecimal(row.fill) > toDecimal(CONTRIBUTION_POLICY.trimAbove),
    )
    .sort((a, b) => {
      const left = toDecimal(a.fill ?? "0");
      const right = toDecimal(b.fill ?? "0");
      return left === right
        ? a.ticker.localeCompare(b.ticker)
        : left > right
          ? -1
          : 1;
    });
  const trims: Trim[] = [];
  const withoutSales: Dilution[] = [];
  const monthly = toDecimal(input.monthlyContribution ?? "0");
  const cent = toDecimal("0.01");
  // A partial denominator can manufacture an oversized holding.
  if (input.rows.some((row) => row.marketValue === null))
    return { withoutSales, trims, room: null, soldThisMonth: null };

  for (const row of oversized) {
    if (row.marketValue === null || row.target === null || row.fill === null) {
      continue;
    }

    const value = toDecimal(row.marketValue);
    const target = toDecimal(row.target);
    if (value <= ZERO || target <= ZERO || portfolio <= ZERO) continue;
    // Solve value / (portfolio + deposits) <= target * trimTo.
    // Keep the denominator exact until the required amount is rounded up.
    const destination = target * toDecimal(CONTRIBUTION_POLICY.trimTo);
    const excessNumerator = value * UNIT * UNIT - portfolio * destination;
    if (excessNumerator <= ZERO) continue;
    const cents = ceilPositive(excessNumerator, destination * cent);
    withoutSales.push({
      ticker: row.ticker,
      amount: formatDecimal(cents * cent, MONEY_PLACES),
      months:
        monthly > ZERO
          ? String(ceilPositive(excessNumerator, destination * monthly))
          : null,
      fillBefore: row.fill,
      weight: formatDecimal(div(value, portfolio), RATIO_PLACES),
      destination: formatDecimal(
        mul(target, toDecimal(CONTRIBUTION_POLICY.trimTo)),
        RATIO_PLACES,
      ),
    });
    if (
      row.marketPrice === null ||
      row.assetClass === "fixed_income" ||
      row.assetClass === "cash"
    )
      continue;
    const quantity = toDecimal(row.quantity);
    if (quantity <= ZERO) continue;
    const nativePrice = toDecimal(row.marketPrice);
    const keep = (destination * portfolio + (UNIT * UNIT) / 2n) / (UNIT * UNIT);
    const excess = sub(value, keep);
    if (excess <= ZERO || nativePrice <= ZERO) continue;

    const exempt = isExemptEquity(row.ticker, row.assetClass, row.currency);
    const step = 10n ** BigInt(SCALE - row.unitPlaces);
    const tradable = (units: Decimal) => (units / step) * step;
    const wanted = tradable((quantity * excess) / value);
    const allowed = exempt ? tradable((leftBrl * UNIT) / nativePrice) : wanted;
    const units = wanted < allowed ? wanted : allowed;
    const amount = (value * units) / quantity;
    if (units <= ZERO || amount <= ZERO) continue;

    if (exempt) leftBrl = sub(leftBrl, mul(units, nativePrice));

    trims.push({
      ticker: row.ticker,
      currency: row.currency,
      units: formatDecimal(units, Math.max(4, row.unitPlaces)),
      amount: formatDecimal(amount, MONEY_PLACES),
      fillBefore: row.fill,
      fillAfter: formatDecimal(
        div(mul(toDecimal(row.fill), sub(value, amount)), value),
        RATIO_PLACES,
      ),
      tax: exempt
        ? "exempt"
        : row.unrealizedPnl !== null && toDecimal(row.unrealizedPnl) <= ZERO
          ? "no-gain"
          : "taxed",
      partial: allowed < wanted,
    });
  }

  return {
    withoutSales,
    trims,
    room: room === null ? null : formatDecimal(room, MONEY_PLACES),
    soldThisMonth: (() => {
      const sold = inDisplay(toDecimal(input.soldThisMonthBrl));
      return sold === null ? null : formatDecimal(sold, MONEY_PLACES);
    })(),
  };
}
