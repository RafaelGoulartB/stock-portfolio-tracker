import { type AssetClass, CASH_TICKER } from "@portifolio-tracker/shared";
import {
  add,
  type Decimal,
  div,
  formatDecimal,
  mul,
  toDecimal,
  ZERO,
} from "../lib/decimal";
import { stockExposure } from "./exposure";

const WEIGHT_PLACES = 8;
/** Targets are edited in hundredths of a percent (`0.0001`). */
const STEP = toDecimal("0.0001");

export type TargetWeight = { ticker: string; targetWeight: string };

export function sumWeights(weights: readonly (string | null)[]): Decimal {
  return weights.reduce(
    (sum, weight) => (weight === null ? sum : add(sum, toDecimal(weight))),
    ZERO,
  );
}

/**
 * Stretches or shrinks every target by the same factor until they add up to
 * `total`, keeping their proportions. Weights land on hundredths of a percent
 * and the steps lost to rounding go to the largest remainders, so the sum is
 * exact. A more precise total keeps full storage precision.
 */
export function scaleTargets(
  targets: readonly TargetWeight[],
  total: string,
): TargetWeight[] {
  const wanted = toDecimal(total);
  const sum = sumWeights(targets.map((target) => target.targetWeight));

  if (sum <= ZERO || wanted < ZERO) {
    return [...targets];
  }

  // Never round the intermediate product. A tiny positive weight could
  // disappear before division and a rounded quotient can cross a grid line.
  const step = wanted % STEP === ZERO ? STEP : 1n;
  const denominator = sum * step;
  const scaled = targets.map((target, index) => {
    const numerator = toDecimal(target.targetWeight) * wanted;
    const floor = (numerator / denominator) * step;

    return {
      index,
      ticker: target.ticker,
      floor,
      rest: numerator % denominator,
    };
  });
  let missing =
    wanted - scaled.reduce((acc, item) => add(acc, item.floor), ZERO);

  for (const item of [...scaled].sort((a, b) =>
    a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1,
  )) {
    if (missing < step) break;
    // A target of zero means "none", so rounding never revives it.
    if (item.floor === ZERO && item.rest === ZERO) continue;

    item.floor = add(item.floor, step);
    missing -= step;
  }

  return scaled.map(({ ticker, floor }) => ({
    ticker,
    targetWeight: formatDecimal(floor, WEIGHT_PLACES),
  }));
}

const ONE = toDecimal("1");
const CENT = toDecimal("0.01");

export type TargetRow = {
  ticker: string;
  assetClass: AssetClass;
  /** In display currency. Watch-only positions have zero value. */
  marketValue: string | null;
  targetWeight: string | null;
};

export type TargetScope =
  | { kind: "non-cash" }
  | { kind: "class"; assetClass: AssetClass }
  | { kind: "asset"; ticker: string };

function inside(row: TargetRow, scope: TargetScope) {
  if (row.ticker === CASH_TICKER) return false;
  if (scope.kind === "class") return row.assetClass === scope.assetClass;
  if (scope.kind === "asset") return row.ticker === scope.ticker;
  return true;
}

/** Cash is never written. Changing its target resizes all assigned weights. */
export function resizeTargets(
  rows: readonly TargetRow[],
  scope: TargetScope,
  weight: string,
): TargetWeight[] {
  const cash = scope.kind === "class" && scope.assetClass === "cash";
  const wanted = toDecimal(weight);
  if (wanted < ZERO || wanted > ONE) return [];
  const active = rows.flatMap((row) =>
    inside(row, cash ? { kind: "non-cash" } : scope) &&
    row.targetWeight &&
    toDecimal(row.targetWeight) > ZERO
      ? [{ ticker: row.ticker, targetWeight: row.targetWeight }]
      : [],
  );
  const amount = cash ? ONE - wanted : wanted;
  if (sumWeights(active.map((row) => row.targetWeight)) === amount) return [];
  return scaleTargets(active, formatDecimal(amount));
}

function bookValue(rows: readonly TargetRow[]): Decimal | null {
  return rows.some((row) => row.marketValue === null)
    ? null
    : sumWeights(rows.map((row) => row.marketValue));
}

/** Never present a partial denominator as a current portfolio weight. */
export function targetClasses(rows: readonly TargetRow[]) {
  const total = bookValue(rows);
  const groups = new Map<
    AssetClass,
    { value: Decimal; target: Decimal; members: number }
  >();
  let assigned = ZERO;
  for (const row of rows) {
    const entry = groups.get(row.assetClass) ?? {
      value: ZERO,
      target: ZERO,
      members: 0,
    };
    const weight = toDecimal(row.targetWeight ?? "0");
    if (row.ticker !== CASH_TICKER) {
      assigned += weight;
      entry.target += weight;
      if (weight > ZERO) entry.members++;
    }
    entry.value += toDecimal(row.marketValue ?? "0");
    groups.set(row.assetClass, entry);
  }
  const cash = groups.get("cash") ?? { value: ZERO, target: ZERO, members: 0 };
  cash.target = assigned > ONE ? ZERO : ONE - assigned;
  groups.set("cash", cash);
  return {
    total: formatDecimal(assigned),
    cash: formatDecimal(cash.target),
    over: assigned > ONE,
    complete: total !== null,
    stocks: {
      today: stockExposure(rows, total, (row) =>
        toDecimal(row.marketValue ?? "0"),
      ),
      target: stockExposure(rows, assigned > ONE ? null : ONE, (row) =>
        toDecimal(row.targetWeight ?? "0"),
      ),
    },
    groups: [...groups].map(([assetClass, entry]) => ({
      assetClass,
      members: entry.members,
      current:
        total && total > ZERO ? formatDecimal(div(entry.value, total)) : null,
      target: formatDecimal(entry.target),
    })),
  };
}

/** Round once, at the last cent, even for very small target percentages. */
function lossAmount(book: Decimal, weight: Decimal, shock: Decimal): string {
  const scale = ONE * ONE * CENT;
  return formatDecimal(
    ((book * weight * shock + scale / 2n) / scale) * CENT,
    2,
  );
}

/**
 * A simultaneous fall in the selected holdings with FX and every other
 * holding fixed. The comparison uses today's portfolio size on both sides.
 * No probabilities, correlations or historical returns enter this calculation.
 */
export function lossScenario(
  rows: readonly TargetRow[],
  scope: TargetScope,
  drop: string,
  tolerance: string | null,
) {
  const shock = toDecimal(drop);
  if (shock <= ZERO || shock > ONE) return null;
  const total = bookValue(rows);
  const slice = rows.filter((row) => inside(row, scope));
  const target = sumWeights(slice.map((row) => row.targetWeight));
  if (
    target > ONE ||
    sumWeights(
      rows
        .filter((row) => row.ticker !== CASH_TICKER)
        .map((row) => row.targetWeight),
    ) > ONE
  )
    return null;
  const projectedLoss = formatDecimal(mul(target, shock));
  if (total === null || total <= ZERO)
    return {
      current: null,
      planned: {
        weight: formatDecimal(target),
        loss: projectedLoss,
        amount: null,
      },
      limit: null,
    };
  const held = sumWeights(slice.map((row) => row.marketValue));
  const budget = tolerance === null ? null : toDecimal(tolerance);
  // Round the exposure ceiling down to a basis point so a rounded proposal
  // can never exceed the loss budget.
  const ceiling =
    budget === null || budget < ZERO
      ? null
      : ((budget * ONE * ONE) / (total * shock * STEP)) * STEP;
  return {
    current: {
      weight: formatDecimal(div(held, total)),
      loss: formatDecimal(div(held * shock, total * ONE)),
      amount: lossAmount(held, ONE, shock),
    },
    planned: {
      weight: formatDecimal(target),
      loss: projectedLoss,
      amount: lossAmount(total, target, shock),
    },
    limit:
      ceiling === null || budget === null
        ? null
        : {
            weight: formatDecimal(ceiling > ONE ? ONE : ceiling),
            exceeds: total * target * shock > budget * ONE * ONE,
          },
  };
}
