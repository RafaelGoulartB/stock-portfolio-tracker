import {
  add,
  type Decimal,
  div,
  formatDecimal,
  mul,
  toDecimal,
  ZERO,
} from "../lib/decimal";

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
 * exact whenever `total` itself is on that grid.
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

  const scaled = targets.map((target, index) => {
    const exact = div(mul(toDecimal(target.targetWeight), wanted), sum);
    const floor = (exact / STEP) * STEP;

    return { index, ticker: target.ticker, floor, rest: exact - floor };
  });
  let missing =
    wanted - scaled.reduce((acc, item) => add(acc, item.floor), ZERO);

  for (const item of [...scaled].sort((a, b) =>
    a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1,
  )) {
    if (missing < STEP) break;
    // A target of zero means "none", so rounding never revives it.
    if (item.floor === ZERO && item.rest === ZERO) continue;

    item.floor = add(item.floor, STEP);
    missing -= STEP;
  }

  return scaled.map(({ ticker, floor }) => ({
    ticker,
    targetWeight: formatDecimal(floor, WEIGHT_PLACES),
  }));
}
