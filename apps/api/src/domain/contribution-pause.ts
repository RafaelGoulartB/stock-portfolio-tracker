import {
  CONTRIBUTION_POLICY,
  type ContributionPause,
} from "@portifolio-tracker/shared";
import { div, formatDecimal, mul, sub, toDecimal, ZERO } from "../lib/decimal";
import { quarterAge } from "./review-cycle";

const RATIO_PLACES = 8;
const ONE = toDecimal("1");

export type PauseInput = {
  /** Native market price, `null` without a quote. */
  marketPrice: string | null;
  /**
   * Native split-adjusted close 12 months ago, `null` when the asset has not
   * traded for a year or its history could not be loaded.
   */
  yearAgoPrice: string | null;
  reviews: readonly { period: string; grade: string | null }[];
  fairValue: string | null;
  fairValuePeriod: string | null;
  /** `YYYY-MM-DD`. */
  today: string;
};

/** Price change over 12 months, `null` when either end is unknown. */
export function yearChange(
  marketPrice: string | null,
  yearAgoPrice: string | null,
): string | null {
  if (marketPrice === null || yearAgoPrice === null) return null;
  const before = toDecimal(yearAgoPrice);

  return before <= ZERO
    ? null
    : formatDecimal(
        sub(div(toDecimal(marketPrice), before), ONE),
        RATIO_PLACES,
      );
}

/**
 * Whether new money should wait for an asset, and why.
 *
 * Only facts pause: a price that halved in a year, or the user's own recent
 * opinion against buying. Unknown or old information is no opinion, so a
 * missing history, grade or fair value never pauses and never favours.
 */
export function contributionPause(input: PauseInput): ContributionPause | null {
  const policy = CONTRIBUTION_POLICY;
  const change = yearChange(input.marketPrice, input.yearAgoPrice);

  if (
    change !== null &&
    toDecimal(change) <= sub(ZERO, toDecimal(policy.deepFall))
  ) {
    return { reason: "deep-fall", change };
  }

  const newest = input.reviews
    .filter(
      (review): review is { period: string; grade: string } =>
        review.grade !== null,
    )
    .reduce<{ period: string; grade: string } | null>(
      (latest, review) =>
        latest === null || review.period > latest.period ? review : latest,
      null,
    );

  if (
    newest &&
    quarterAge(newest.period, input.today) <= policy.gradeMaxAge &&
    toDecimal(newest.grade) < toDecimal(policy.gradePause)
  ) {
    return {
      reason: "low-grade",
      grade: newest.grade,
      period: newest.period,
    };
  }

  if (
    input.marketPrice !== null &&
    input.fairValue !== null &&
    input.fairValuePeriod !== null &&
    quarterAge(input.fairValuePeriod, input.today) <= policy.fairValueMaxAge
  ) {
    const price = toDecimal(input.marketPrice);
    const fair = toDecimal(input.fairValue);

    if (fair > ZERO && price >= mul(fair, toDecimal(policy.pricePause))) {
      return {
        reason: "above-fair-value",
        premium: formatDecimal(sub(div(price, fair), ONE), RATIO_PLACES),
      };
    }
  }

  return null;
}
