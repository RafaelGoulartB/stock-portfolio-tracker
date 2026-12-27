import { z } from "zod";
import { type Currency, currencySchema } from "./currency";
import { positiveDecimal } from "./decimal";
import { fxSourceSchema } from "./fx";
import { quoteSourceSchema } from "./quotes";
import type { AssetClass } from "./transactions";

/** Weekly returns measured, about two years, ending on the last full week. */
export const RISK_WINDOW_WEEKS = 104;
/** Weeks behind "the worst month", so months never depend on the calendar. */
export const RISK_MONTH_WEEKS = 4;
/**
 * Oldest close that can stand for a week end. A Friday holiday carries the
 * close of the days before it; anything older is a hole, not a price.
 */
export const RISK_MAX_CLOSE_AGE_DAYS = 10;
/**
 * Rank correlation every pair of a "moves together" group must reach. With
 * 104 weeks, unrelated assets stay under about 0.35 even across the hundreds
 * of pairs of a portfolio, so chance alone does not form a group.
 */
export const RISK_GROUP_MIN_CORRELATION = 0.6;
export const RISK_MAX_GROUPS = 6;
/** Share of the swings over share of the money that is worth pointing out. */
export const RISK_OUTSIZED_RATIO = 2;
/** Below this measured share, the page warns before showing any number. */
export const RISK_LOW_COVERAGE = 0.8;
/** One week holding this much of the variance is disclosed. */
export const RISK_DOMINANT_WEEK_SHARE = 0.2;

export const RISK_FACTORS = ["ibovespa", "sp500", "usdBrl"] as const;
export type RiskFactor = (typeof RISK_FACTORS)[number];

/** Stress readings, each move in the factor's own currency. */
export const RISK_SHOCKS = [
  { id: "ibovespa", moves: { ibovespa: -0.3 } },
  { id: "sp500", moves: { sp500: -0.3 } },
  { id: "bothMarkets", moves: { ibovespa: -0.3, sp500: -0.3 } },
  { id: "usdBrl", moves: { usdBrl: -0.15 } },
] as const satisfies readonly {
  id: string;
  moves: Partial<Record<RiskFactor, number>>;
}[];
export type RiskShockId = (typeof RISK_SHOCKS)[number]["id"];

export const riskOverviewInput = z.object({
  displayCurrency: currencySchema.default("BRL"),
  quoteSource: quoteSourceSchema.default("yahoo"),
  /** Per-ticker native prices for `manual` quotes, keyed by ticker. */
  manualPrices: z.record(z.string(), positiveDecimal).optional(),
  fxSource: fxSourceSchema.default("frankfurter"),
  /** Required when `fxSource` is `manual`. */
  manualRate: positiveDecimal.optional(),
});

/**
 * - `no_price`: no current price, so even its weight is unknown;
 * - `no_history`: the provider gave no past prices, or none exist;
 * - `short_history`: traded for less than the window;
 * - `gaps`: weeks without a price inside the window;
 * - `fx`: no USD/BRL history to convert it.
 */
export type RiskExclusionReason =
  | "no_price"
  | "no_history"
  | "short_history"
  | "gaps"
  | "fx";

export type RiskExclusion = {
  ticker: string;
  assetClass: AssetClass;
  reason: RiskExclusionReason;
  /** Share of the portfolio, unknown when any current price is missing. */
  weight: string | null;
  /** First close inside the window, for `short_history`. */
  since: string | null;
};

/** Ratios are decimal strings (`0.12` is 12%); money is in display currency. */
export type RiskShare = {
  /** Share of the measured money. */
  weight: string;
  /**
   * Share of the portfolio's swings; the shares add up to 1. Negative when
   * the holding softened them, `null` when the portfolio did not move.
   */
  riskShare: string | null;
};

export type RiskAsset = RiskShare & {
  ticker: string;
  assetClass: AssetClass;
  currency: Currency;
};

/** `key` is a category id, a currency, `cash`, or `none` (no category). */
export type RiskGroupShare = RiskShare & { key: string };

export type RiskMove = { percent: string; money: string };

export type RiskTogether = RiskShare & {
  /** Largest holding first. */
  tickers: string[];
  /** Average share of weeks in which two of them moved the same way. */
  sameDirection: string;
};

export type RiskMeasurement = {
  /** First and last week end; the first one only opens the first return. */
  from: string;
  to: string;
  weeks: number;
  measuredValue: string;
  /** Share of the entire current value, unknown if any holding is unpriced. */
  coverage: string | null;
  /** Standard deviation of the weekly returns, times the root of 52. */
  volatility: string;
  /** Largest fall from a previous high; zero when it never fell. */
  maxDrawdown: RiskMove & {
    peak: string;
    trough: string;
    /** First week end back at the high; `null` while still below it. */
    recovered: string | null;
  };
  /** `weekEnd` is the Friday that closes the period. */
  worstWeek: RiskMove & { weekEnd: string };
  worstMonth: RiskMove & { weekEnd: string };
  /** The week with most of the variance, when it is worth disclosing. */
  dominantWeek: { weekEnd: string; varianceShare: string } | null;
  /** The Ibovespa over the same weeks and in the same currency. */
  ibovespa: {
    volatility: string;
    /** Portfolio volatility over the index's. */
    ratio: string | null;
    maxDrawdown: string;
  } | null;
  /** Distance from the previous high at every week end. */
  curve: { weekEnd: string; portfolio: string; ibovespa: string | null }[];
  assets: RiskAsset[];
  byCategory: RiskGroupShare[];
  byCurrency: RiskGroupShare[];
  /** Fewest holdings that add up to half of the swings. */
  halfOfRiskIn: number | null;
  together: RiskTogether[];
  /** Same-direction share of a typical pair of holdings. */
  typicalSameDirection: string | null;
  stress: {
    shocks: {
      id: RiskShockId;
      /** `null` when a factor it moves has no data. */
      result: RiskMove | null;
      /** What converting currencies alone would do, for `usdBrl`. */
      currencyOnly: string | null;
    }[];
    /** Share of the weekly swings the three factors explain together. */
    explained: string | null;
  };
};

export type RiskOverview = {
  displayCurrency: Currency;
  excluded: RiskExclusion[];
  /** A manual rate is one number, so it carries no currency move. */
  flatFx: boolean;
} & (
  | { status: "ok"; measurement: RiskMeasurement }
  /**
   * - `empty`: nothing but cash is held;
   * - `manual_quotes`: typed prices have no past;
   * - `unmeasured`: no holding has the whole window.
   */
  | { status: "empty" | "manual_quotes" | "unmeasured"; measurement: null }
);
