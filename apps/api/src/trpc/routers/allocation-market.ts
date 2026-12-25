import {
  type AssetClass,
  CASH_TICKER,
  type Currency,
  type QuoteSource,
  type ValuationSkill,
} from "@portifolio-tracker/shared";
import {
  type ClosePoint,
  type FairValueReview,
  referencePrice,
  skillObservations,
  valuationSkill,
  yearAgoClose,
} from "../../domain/valuation-skill";
import { createConcurrencyLimiter } from "../../lib/async";
import { getQuoteProvider, QuoteUnavailableError } from "../../lib/quotes";
import { monthsAgo } from "./allocation-helpers";

/** Series the allocation screen may fetch at once; the provider caches them. */
const SERIES_CONCURRENCY = 6;
/** The close a year ago; one extra month absorbs holidays. */
const LOOKBACK_MONTHS = 13;
/**
 * Days fetched before the oldest fair value, so a reference day that fell on
 * a weekend or holiday (every 31 December on B3) still finds a prior close.
 */
const REFERENCE_LEAD_DAYS = 10;

function daysBefore(day: string, days: number): string {
  const [year = 1970, month = 1, date = 1] = day.split("-").map(Number);

  return new Date(Date.UTC(year, month - 1, date - days))
    .toISOString()
    .slice(0, 10);
}

export type MarketSignalAsset = {
  ticker: string;
  assetClass: AssetClass;
  currency: Currency;
  targetWeight: string | null;
};

export type MarketSignals = {
  /** Close 12 months ago per ticker, only where the history reaches it. */
  yearAgoPrices: Map<string, string>;
  /** Close on the day each `ticker|period` fair value was known. */
  referencePrices: Map<string, string>;
  skill: ValuationSkill;
  /** Tickers whose price history could not be loaded. */
  unavailable: string[];
  /**
   * False with manual quotes: a manual price has no real history, so the
   * 12-month change, review nudges and the track record are off rather than
   * computed from a flat line.
   */
  available: boolean;
};

/**
 * Loads the price history behind the plan: the close a year ago for targeted
 * assets, and the closes on the day each fair value was known and 12 months
 * later (the valuation track record). History is never stored; the quote
 * provider's series cache keeps repeat loads cheap. A user's "refresh quotes"
 * deliberately does not force these: every price read here is in the past, so
 * refetching multi-year series would spend provider quota without changing
 * them. A ticker whose history fails is never paused by it and is reported in
 * `unavailable` (and as `missing` in the skill) so the screen can say so.
 */
export async function loadMarketSignals(input: {
  assets: readonly MarketSignalAsset[];
  reviews: readonly FairValueReview[];
  today: string;
  quoteSource: QuoteSource;
}): Promise<MarketSignals> {
  const provider = getQuoteProvider(input.quoteSource);
  const byTicker = new Map(input.assets.map((asset) => [asset.ticker, asset]));
  const reviewed = new Set(input.reviews.map((review) => review.ticker));
  const tickers = input.assets
    .filter(
      (asset) =>
        asset.ticker !== CASH_TICKER &&
        asset.assetClass !== "cash" &&
        asset.assetClass !== "fixed_income" &&
        (asset.targetWeight !== null || reviewed.has(asset.ticker)),
    )
    .map((asset) => asset.ticker);

  const earliestReview = input.reviews.reduce<string | null>(
    (earliest, review) =>
      earliest === null || review.asOf < earliest ? review.asOf : earliest,
    null,
  );
  const yearStart = monthsAgo(input.today, LOOKBACK_MONTHS);
  const start =
    earliestReview !== null &&
    daysBefore(earliestReview, REFERENCE_LEAD_DAYS) < yearStart
      ? daysBefore(earliestReview, REFERENCE_LEAD_DAYS)
      : yearStart;
  const limit = createConcurrencyLimiter(SERIES_CONCURRENCY);
  const seriesByTicker = new Map<string, ClosePoint[]>();
  const unavailable: string[] = [];

  if (input.quoteSource === "manual") {
    const { pending, missing } = skillObservations(
      input.reviews,
      new Map(),
      input.today,
    );

    return {
      yearAgoPrices: new Map(),
      referencePrices: new Map(),
      skill: valuationSkill([], { pending, missing }),
      unavailable: [],
      available: false,
    };
  }

  await Promise.all(
    tickers.map((ticker) =>
      limit(async () => {
        const asset = byTicker.get(ticker);
        if (!asset) return;

        try {
          const points = await provider.getSeries({
            ticker,
            assetClass: asset.assetClass,
            currency: asset.currency,
            start,
            end: input.today,
          });
          seriesByTicker.set(ticker, points);
        } catch (error) {
          if (!(error instanceof QuoteUnavailableError)) {
            console.warn(`Price history failed for ${ticker}`, error);
          }
          unavailable.push(ticker);
        }
      }),
    ),
  );

  const yearAgoPrices = new Map<string, string>();
  for (const [ticker, points] of seriesByTicker) {
    const close = yearAgoClose(points, input.today);
    if (close !== null) yearAgoPrices.set(ticker, close);
  }

  const referencePrices = new Map<string, string>();
  for (const review of input.reviews) {
    const points = seriesByTicker.get(review.ticker);
    if (!points) continue;
    const price = referencePrice(points, review.asOf);
    if (price !== null) {
      referencePrices.set(`${review.ticker}|${review.period}`, price);
    }
  }

  const { observations, pending, missing } = skillObservations(
    input.reviews,
    seriesByTicker,
    input.today,
  );

  return {
    yearAgoPrices,
    referencePrices,
    skill: valuationSkill(observations, { pending, missing }),
    unavailable: unavailable.sort(),
    available: true,
  };
}
