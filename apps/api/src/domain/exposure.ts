import type { AllocationRow } from "@portifolio-tracker/shared";
import {
  add,
  type Decimal,
  div,
  formatDecimal,
  sub,
  toDecimal,
  ZERO,
} from "../lib/decimal";

const WEIGHT_PLACES = 8;

export type ExposureGroup = {
  key: string;
  /** Share of the portfolio held today, `0`–`1`. */
  current: string;
  /** Sum of the group's targets, on the same base. */
  target: string;
  /** `target - current`. */
  gap: string;
  /** Assets of the group with money in them. */
  held: number;
};

/**
 * Current and target weight per group (category, currency, asset class...) of
 * the portfolio.
 * Groups with neither a holding nor a target say nothing and are left out;
 * the rest come largest target first, then largest holding.
 */
export function groupExposure(
  rows: readonly AllocationRow[],
  groupOf: (row: AllocationRow) => string,
): ExposureGroup[] {
  // Every bar needs the same fully priced denominator.
  if (rows.some((row) => row.hasPosition && row.plan.weight === null))
    return [];
  const groups = new Map<
    string,
    { current: Decimal; target: Decimal; held: number }
  >();

  for (const row of rows) {
    const key = groupOf(row);
    const group = groups.get(key) ?? { current: ZERO, target: ZERO, held: 0 };

    group.current = add(group.current, toDecimal(row.plan.weight ?? "0"));
    group.target = add(group.target, toDecimal(row.plan.target ?? "0"));
    group.held += row.hasPosition ? 1 : 0;
    groups.set(key, group);
  }

  return [...groups.entries()]
    .filter(([, group]) => group.current !== ZERO || group.target !== ZERO)
    .sort(([, a], [, b]) =>
      a.target !== b.target
        ? a.target > b.target
          ? -1
          : 1
        : a.current === b.current
          ? 0
          : a.current > b.current
            ? -1
            : 1,
    )
    .map(([key, group]) => ({
      key,
      current: formatDecimal(group.current, WEIGHT_PLACES),
      target: formatDecimal(group.target, WEIGHT_PLACES),
      gap: formatDecimal(sub(group.target, group.current), WEIGHT_PLACES),
      held: group.held,
    }));
}

export type StockExposure = {
  /** The three largest positive positions in order of value, or fewer. */
  tickers: string[];
  largest: string;
  combined: string;
};

export type StockComparison = {
  today: StockExposure | null;
  after?: StockExposure | null;
  target: StockExposure | null;
};

/**
 * Measures direct stock and BDR weights against the whole portfolio. The
 * leaders can change between snapshots. Asset labels give no reliable way to
 * consolidate issuers or look through a fund, so this is a ticker comparison.
 */
export function stockExposure<
  T extends Pick<AllocationRow, "ticker" | "assetClass">,
>(
  assets: readonly T[],
  total: Decimal | null,
  exposureOf: (asset: T, index: number) => Decimal,
): StockExposure | null {
  if (total === null || total <= ZERO) return null;
  const leaders: { ticker: string; value: Decimal }[] = [];
  for (const [index, asset] of assets.entries()) {
    const { assetClass, ticker } = asset;
    if (
      assetClass !== "stock_br" &&
      assetClass !== "stock_us" &&
      assetClass !== "bdr"
    )
      continue;
    const value = exposureOf(asset, index);
    if (value <= ZERO) continue;
    const rank = leaders.findIndex(
      (other) =>
        value > other.value || (value === other.value && ticker < other.ticker),
    );
    if (rank < 0 && leaders.length === 3) continue;
    leaders.splice(rank < 0 ? leaders.length : rank, 0, { ticker, value });
    if (leaders.length > 3) leaders.pop();
  }
  const sum = leaders.reduce((acc, item) => add(acc, item.value), ZERO);
  return {
    tickers: leaders.map((item) => item.ticker),
    largest: formatDecimal(
      div(leaders[0]?.value ?? ZERO, total),
      WEIGHT_PLACES,
    ),
    combined: formatDecimal(div(sum, total), WEIGHT_PLACES),
  };
}
