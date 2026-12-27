import {
  CONTRIBUTION_POLICY,
  type ContributionPause,
  type PlanPosition,
  type PlanStatus,
} from "@portifolio-tracker/shared";
import {
  add,
  type Decimal,
  div,
  formatDecimal,
  sub,
  toDecimal,
  ZERO,
} from "../lib/decimal";

const RATIO_PLACES = 8;
const ONE = toDecimal("1");

export type PlanPositionInput = {
  targetWeight: string | null;
  /** Display-currency value: `"0"` when not held, `null` when unpriced. */
  marketValue: string | null;
  pause: ContributionPause | null;
  yearChange: string | null;
  marketPrice: string | null;
  /** Native close on the day the fair value was written. */
  referencePrice: string | null;
};

function ratio(value: Decimal): string {
  return formatDecimal(value, RATIO_PLACES);
}

/** Normalize weights only once so small targets survive both views. */
export function targetFill(
  value: Decimal,
  target: Decimal,
  book: Decimal,
  plan: Decimal,
): Decimal {
  return book > ZERO && target > ZERO ? div(value * plan, book * target) : ZERO;
}

function statusOf(fill: Decimal): PlanStatus {
  const band = toDecimal(CONTRIBUTION_POLICY.onPlanBand);

  if (fill > toDecimal(CONTRIBUTION_POLICY.trimAbove)) return "oversized";
  if (fill > add(ONE, band)) return "above";
  return fill >= sub(ONE, band) ? "on-plan" : "below";
}

/**
 * Compares every asset, cash included, with its share of the portfolio.
 * Assets are read together because both sides of the ratio depend on the
 * whole book. Cash takes what the other targets leave free, so targets only
 * need scaling when the user assigned more than 100%.
 *
 * A holding nobody could price is left out of both sides. Keeping its target
 * while its value is missing would make every other asset look fuller.
 */
export function planPositions(
  inputs: readonly PlanPositionInput[],
): PlanPosition[] {
  const held = inputs.reduce(
    (sum, input) => add(sum, toDecimal(input.marketValue ?? "0")),
    ZERO,
  );
  const planned = inputs.reduce(
    (sum, input) =>
      input.marketValue === null
        ? sum
        : add(sum, toDecimal(input.targetWeight ?? "0")),
    ZERO,
  );
  const drift = toDecimal(CONTRIBUTION_POLICY.reviewDrift);

  return inputs.map((input): PlanPosition => {
    const weight =
      input.marketValue === null
        ? null
        : held > ZERO
          ? div(toDecimal(input.marketValue), held)
          : ZERO;
    const own =
      input.targetWeight === null ? null : toDecimal(input.targetWeight);
    const target =
      own === null || weight === null
        ? null
        : planned > ZERO
          ? div(own, planned)
          : ZERO;
    const fill =
      input.marketValue === null || own === null || own <= ZERO
        ? null
        : targetFill(toDecimal(input.marketValue), own, held, planned);
    const moved =
      input.marketPrice !== null &&
      input.referencePrice !== null &&
      toDecimal(input.referencePrice) > ZERO
        ? sub(
            div(toDecimal(input.marketPrice), toDecimal(input.referencePrice)),
            ONE,
          )
        : null;

    return {
      status:
        own === null
          ? "no-target"
          : weight === null || target === null
            ? "no-price"
            : fill === null
              ? // A target of zero: anything still held is on its way out.
                weight > ZERO
                ? "above"
                : "on-plan"
              : statusOf(fill),
      weight: weight === null ? null : ratio(weight),
      target: target === null ? null : ratio(target),
      fill: fill === null ? null : ratio(fill),
      gap:
        weight === null || target === null ? null : ratio(sub(target, weight)),
      pause: own === null ? null : input.pause,
      yearChange: input.yearChange,
      priceSinceFairValue: moved === null ? null : ratio(moved),
      reviewSuggested:
        moved !== null && (moved >= drift || moved <= sub(ZERO, drift)),
    };
  });
}
