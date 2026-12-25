import { type AllocationRow, CASH_TICKER } from "@portifolio-tracker/shared";
import {
  add,
  type Decimal,
  formatDecimal,
  sub,
  toDecimal,
  ZERO,
} from "../lib/decimal";

const WEIGHT_PLACES = 8;

export type ExposureGroup = {
  key: string;
  /** Share of the invested money held today, `0`–`1`. */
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
 * the invested money. Cash answers to the reserve goal, not to a target, so it
 * belongs to no group.
 * Groups with neither a holding nor a target say nothing and are left out;
 * the rest come largest target first, then largest holding.
 */
export function groupExposure(
  rows: readonly AllocationRow[],
  groupOf: (row: AllocationRow) => string,
): ExposureGroup[] {
  const groups = new Map<
    string,
    { current: Decimal; target: Decimal; held: number }
  >();

  for (const row of rows) {
    if (row.ticker === CASH_TICKER) continue;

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
