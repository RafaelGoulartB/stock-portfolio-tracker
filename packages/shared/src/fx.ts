import { z } from "zod";
import { currencySchema } from "./currency";
import { isoDate, positiveDecimal } from "./decimal";
import { quoteSourceSchema } from "./quotes";

/**
 * FX rate providers. Implementations live in the API (`lib/fx`) behind the
 * `FxProvider` interface, so new quote sources can be added by registering
 * another provider without touching routers or the web app.
 */
export const FX_SOURCE_IDS = ["frankfurter", "bcb_ptax", "manual"] as const;
export const fxSourceSchema = z.enum(FX_SOURCE_IDS);
export type FxSource = z.infer<typeof fxSourceSchema>;

export const FX_SOURCE_LABELS: Record<FxSource, string> = {
  frankfurter: "Frankfurter (ECB reference)",
  bcb_ptax: "BCB PTAX (Banco Central do Brasil)",
  manual: "Manual rate",
};

/** Official BCB PTAX (sell rate) of a trade date, or the business day before it. */
export const tradeFxInput = z.object({ tradedAt: isoDate });

export const tradeFxSchema = z.object({
  /** BRL per 1 USD. */
  rate: z.string(),
  /** Business day the PTAX refers to; earlier than the trade on holidays. */
  asOf: z.string(),
});

export type TradeFx = z.infer<typeof tradeFxSchema>;

/**
 * Whether an FX quote query can run and whether the manual rate is unusable.
 *
 * A manual source with an unparsed rate has nothing to fetch, so the query is
 * disabled. TanStack Query reports a disabled query as `pending`, so callers
 * must gate their loading readout on `enabled` to avoid a spinner that never
 * resolves. `manualRateInvalid` drives the actionable inline message.
 */
export function fxQuoteGate(input: {
  fxSource: FxSource;
  manualRateValid: boolean;
}): { enabled: boolean; manualRateInvalid: boolean } {
  const isManual = input.fxSource === "manual";

  return {
    enabled: isManual ? input.manualRateValid : true,
    manualRateInvalid: isManual && !input.manualRateValid,
  };
}

/**
 * Extra costs applied only when sizing a contribution in BRL for a USD
 * asset: broker spread, then IOF. Portfolio valuation always uses the
 * spot dollar; these factors never leave the contribution planner.
 *
 * The IOF is the 1.1% charged on a person's remittance to invest abroad
 * (Decree 6.306/2007 as amended in 2025), not the 0.38% that applied before
 * nor the 3.5% of a remittance without an investment purpose.
 */
export const FX_EXECUTION_SPREAD = "0.015";
export const FX_EXECUTION_IOF = "0.011";

/** `rate` is always BRL per 1 USD, travelling as a decimal string. */
export const fxRateSchema = z.object({
  from: currencySchema,
  to: currencySchema,
  rate: positiveDecimal,
  /** Calendar day the quote refers to, `YYYY-MM-DD`. */
  asOf: z.string(),
  source: fxSourceSchema,
});

export type FxRate = z.infer<typeof fxRateSchema>;

export const getFxRateInput = z.object({
  from: currencySchema,
  to: currencySchema,
  source: fxSourceSchema.default("frankfurter"),
  /** Required when `source` is `manual`. Ignored by external providers. */
  manualRate: positiveDecimal.optional(),
  /** `YYYY-MM-DD` close for month snapshots; omitted means latest spot. */
  asOf: isoDate.optional(),
});

export type GetFxRateInput = z.input<typeof getFxRateInput>;

/**
 * Lets the server resolve USD/BRL itself when the caller sends no explicit
 * `usdBrlRate`, the way `performance.history` already does.
 *
 * This removes a client waterfall: a screen no longer has to fetch the rate,
 * wait, and only then ask for its portfolio. `usdBrlRate` still wins when
 * present, so a caller that already holds a rate (a write dialog, for
 * instance) keeps full control of the number used.
 */
export const fxResolutionFields = {
  /** Provider used when `usdBrlRate` is absent. */
  fxSource: fxSourceSchema.optional(),
  /** Required when `fxSource` is `manual` and no `usdBrlRate` is given. */
  manualRate: positiveDecimal.optional(),
} as const;

/** Consolidation target: every position is shown converted to this. */
export const positionsListInput = z.object({
  displayCurrency: currencySchema.default("BRL"),
  /** BRL per 1 USD. Required when holdings span both currencies. */
  usdBrlRate: positiveDecimal.optional(),
  ...fxResolutionFields,
  /**
   * Snapshot date (`YYYY-MM-DD`, month-end for past months). Only trades on
   * or before this day consolidate; quotes resolve at its close. Omitted
   * means the live portfolio today.
   */
  asOf: isoDate.optional(),
  /** Market-quote source used for financial values and allocation. */
  quoteSource: quoteSourceSchema.default("yahoo"),
  /**
   * Per-ticker native-currency prices for `manual` quotes, keyed by
   * upper-case ticker. Owned by the frontend until a server table lands.
   */
  manualPrices: z.record(z.string(), positiveDecimal).optional(),
  /** Explicit user action that bypasses completed market-quote cache entries. */
  forceRefresh: z.boolean().optional(),
});

export type PositionsListInput = z.input<typeof positionsListInput>;

/** Live portfolio request used by the daily performance screen. */
export const dailyTrackingInput = positionsListInput.omit({ asOf: true });

export type DailyTrackingInput = z.input<typeof dailyTrackingInput>;
