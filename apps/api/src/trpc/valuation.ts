import type {
  Currency,
  FxSource,
  Position,
  QuoteSource,
  ValuedPosition,
} from "@portifolio-tracker/shared";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { allocationAssets, cashBalances } from "../db/schema";
import {
  type ConsolidationInput,
  consolidatePositions,
  convertPositions,
  filterTransactionsByAsOf,
  isOpenQuantity,
  type ValuationQuote,
  valuePositions,
  withCashPosition,
} from "../domain/positions";
import {
  getQuoteProvider,
  getQuoteWithManualFallback,
  QuoteUnavailableError,
} from "../lib/quotes";
import { memoizeRequest } from "../lib/request-memo";
import { resolveUsdBrlRate } from "./fx-rate";
import { loadTransactions } from "./routers/transactions";

export type ValuationRequest = {
  userId: string;
  displayCurrency: Currency;
  /** Required whenever the portfolio mixes currencies. */
  usdBrlRate?: string;
  /** Used to resolve the rate here when `usdBrlRate` is absent. */
  fxSource?: FxSource;
  /** Only meaningful when `fxSource` is `manual`. */
  manualRate?: string;
  quoteSource: QuoteSource;
  /** Per-ticker native prices for the `manual` source, any casing. */
  manualPrices?: Record<string, string>;
  /** Already-loaded persisted manual prices, used by Allocation to avoid a duplicate query. */
  storedManualPrices?: Record<string, string>;
  /**
   * Already-loaded trade log. A caller that needs the ledger for its own
   * reasons passes it here so the account history is read once per request.
   */
  transactions?: ConsolidationInput[];
  /** Already-loaded stored cash balance (`null` when the account has none). */
  cashAmount?: string | null;
  /** `YYYY-MM-DD` snapshot; omitted values the live portfolio. */
  asOf?: string;
  /**
   * Include the live cash row. Defaults to true for the live book and false
   * for dated snapshots. Daily tracking keeps cash even on a weekend as-of.
   */
  includeCash?: boolean;
  /** Bypass completed provider quote caches for this explicit refresh. */
  forceRefresh?: boolean;
};

export type ValuationResult = {
  /** The whole trade log, so callers can derive their own dates. */
  transactions: ConsolidationInput[];
  positions: ValuedPosition[];
  /** Tickers the provider had no price for, ascending. */
  missing: string[];
  /** Tickers valued from a stored/client manual price after the live quote failed. */
  manual: string[];
  /**
   * Rate actually used to consolidate, whether it came from the caller or was
   * resolved here. `null` when the portfolio needed no conversion.
   */
  usdBrlRate: string | null;
  /** Provider quotes used to value the book, including previous close. */
  quotes: Map<string, ValuationQuote>;
};

/** Stored native per-unit values used when a market provider cannot quote. */
export async function loadStoredManualPrices(
  userId: string,
): Promise<Record<string, string>> {
  return memoizeRequest(`manual-prices:${userId}`, () =>
    loadStoredManualPricesUncached(userId),
  );
}

async function loadStoredManualPricesUncached(
  userId: string,
): Promise<Record<string, string>> {
  const rows = await db
    .select({
      ticker: allocationAssets.ticker,
      manualPrice: allocationAssets.manualPrice,
    })
    .from(allocationAssets)
    .where(eq(allocationAssets.userId, userId));

  return Object.fromEntries(
    rows
      .filter((asset) => asset.manualPrice !== null)
      .map((asset) => [asset.ticker, asset.manualPrice as string]),
  );
}

/**
 * The stored cash balance, read once per request. Allocation reads it in its
 * first query wave and passes it in, so valuation adds no round trip after
 * the ledger.
 */
export function loadCash(userId: string): Promise<{
  amount: string;
  reserveAmount: string | null;
  reservePercent: string | null;
} | null> {
  return memoizeRequest(`cash:${userId}`, async () => {
    const [row] = await db
      .select({
        amount: cashBalances.amount,
        reserveAmount: cashBalances.reserveAmount,
        reservePercent: cashBalances.reservePercent,
      })
      .from(cashBalances)
      .where(eq(cashBalances.userId, userId))
      .limit(1);
    return row ?? null;
  });
}

export async function loadCashAmount(userId: string): Promise<string | null> {
  return (await loadCash(userId))?.amount ?? null;
}

/**
 * Consolidates the trade log, converts it into the display currency and
 * values every open position with the requested quote source. Shared by the
 * screens that need a valued portfolio (positions, allocation) so the
 * conversion and quote-failure rules live in one place.
 *
 * A ticker without a quote is reported in `missing` and keeps `null` market
 * fields; only a provider that fails for *every* ticker raises.
 */
export async function loadValuedPortfolio(
  request: ValuationRequest,
): Promise<ValuationResult> {
  const key = [
    "valuation",
    request.userId,
    request.displayCurrency,
    request.quoteSource,
    request.asOf ?? "live",
    request.includeCash === undefined
      ? "cash-default"
      : request.includeCash
        ? "cash"
        : "no-cash",
    request.usdBrlRate ?? "",
    request.fxSource ?? "",
    request.manualRate ?? "",
    JSON.stringify(request.manualPrices ?? {}),
    request.transactions ? "preloaded-tx" : "tx",
    request.storedManualPrices ? "preloaded-manuals" : "manuals",
    request.cashAmount !== undefined ? "preloaded-cash" : "cash-read",
    request.forceRefresh ? "refresh" : "cached",
  ].join("|");

  return memoizeRequest(key, () => loadValuedPortfolioUncached(request));
}

function missingRateError(): TRPCError {
  return new TRPCError({
    code: "BAD_REQUEST",
    message: "An USD/BRL rate is required to consolidate mixed currencies",
  });
}

async function loadValuedPortfolioUncached(
  request: ValuationRequest,
): Promise<ValuationResult> {
  const includeCash = request.includeCash ?? request.asOf === undefined;
  const [transactions, storedManualPrices, cashAmount] = await Promise.all([
    request.transactions ?? loadTransactions(request.userId),
    request.storedManualPrices ?? loadStoredManualPrices(request.userId),
    !includeCash
      ? null
      : request.cashAmount !== undefined
        ? request.cashAmount
        : loadCashAmount(request.userId),
  ]);
  const native = consolidatePositions(
    filterTransactionsByAsOf(transactions, request.asOf ?? null),
  );
  const needsRate =
    native.some((position) => position.currency !== request.displayCurrency) ||
    (includeCash && request.displayCurrency !== "BRL");

  if (
    needsRate &&
    !request.usdBrlRate &&
    request.fxSource === "manual" &&
    !request.manualRate
  ) {
    // Known before any quote is requested: fail without spending provider
    // calls whose results would be discarded.
    throw missingRateError();
  }

  const manualPrices = {
    ...storedManualPrices,
    ...Object.fromEntries(
      Object.entries(request.manualPrices ?? {}).map(([ticker, price]) => [
        ticker.toUpperCase(),
        price,
      ]),
    ),
  };
  const provider = getQuoteProvider(request.quoteSource);
  const quotes = new Map<string, ValuationQuote>();
  const missing: string[] = [];
  const manual: string[] = [];
  let providerFailures = 0;
  let lastProviderError: string | null = null;

  // Resolved only when the portfolio actually needs a conversion, so a
  // single-currency account never triggers an upstream FX request. Quotes are
  // native-currency, so the rate is fetched alongside them, not before.
  const [usdBrlRate] = await Promise.all([
    needsRate && !request.usdBrlRate
      ? resolveUsdBrlRate(request)
      : Promise.resolve(request.usdBrlRate),
    Promise.all(
      native.map(async (position) => {
        if (!isOpenQuantity(position.quantity)) {
          return;
        }

        try {
          const resolved = await getQuoteWithManualFallback(provider, {
            ticker: position.ticker,
            assetClass: position.assetClass,
            currency: position.currency,
            asOf: request.asOf,
            manualPrice: manualPrices[position.ticker],
            forceRefresh: request.forceRefresh,
          });

          quotes.set(position.ticker, {
            ticker: resolved.quote.ticker,
            price: resolved.quote.price,
            asOf: resolved.quote.asOf,
            previousClose: resolved.quote.previousClose,
            previousCloseAsOf: resolved.quote.previousCloseAsOf,
          });

          if (resolved.manual) {
            manual.push(position.ticker);
          }
        } catch (error) {
          missing.push(position.ticker);

          if (!(error instanceof QuoteUnavailableError)) {
            providerFailures += 1;
            lastProviderError =
              error instanceof Error ? error.message : "Quote provider failed";
          }
        }
      }),
    ),
  ]);

  if (needsRate && !usdBrlRate) {
    throw missingRateError();
  }

  let converted: Position[];

  try {
    converted = convertPositions(
      native,
      request.displayCurrency,
      usdBrlRate ?? null,
    );
  } catch {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "The USD/BRL rate is invalid",
    });
  }

  if (quotes.size === 0 && providerFailures > 0) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: lastProviderError ?? "Quote provider failed",
    });
  }

  const valued = valuePositions(
    converted,
    quotes,
    request.displayCurrency,
    usdBrlRate ?? null,
  );

  return {
    transactions,
    positions: includeCash
      ? withCashPosition(
          valued,
          cashAmount ?? "0",
          request.displayCurrency,
          usdBrlRate ?? null,
        )
      : valued,
    missing: missing.sort(),
    manual: manual.sort(),
    usdBrlRate: usdBrlRate ?? null,
    quotes,
  };
}
