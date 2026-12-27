import {
  type AssetClass,
  BENCHMARK_IDS,
  type BenchmarkId,
  type Currency,
  FX_SOURCE_LABELS,
  performanceBenchmarksInput,
  performanceHistoryInput,
  US_DIVIDEND_WITHHOLDING_RATE,
} from "@portifolio-tracker/shared";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import {
  benchmarkLevels,
  compareWithBenchmark,
  convertLevels,
  incomeFlows,
  mergeDuplicatePayouts,
  serializeComparison,
} from "../../domain/benchmarks";
import {
  attachDividendEntitlements,
  INCOME_ASSET_CLASSES,
} from "../../domain/dividends";
import {
  buildPerformanceHistory,
  createSeriesLookup,
  liveFixedIncome,
  type PerformanceRateLookup,
  type PortfolioReturnWindow,
  performancePeriod,
  portfolioReturnWindow,
  withLiveBalances,
} from "../../domain/performance";
import {
  type ConsolidationInput,
  consolidatePositions,
  convertMoney,
  filterTransactionsByAsOf,
  isOpenQuantity,
} from "../../domain/positions";
import {
  BENCHMARK_PROVIDERS,
  BenchmarkUnavailableError,
} from "../../lib/benchmarks";
import { formatDecimal, mul, toDecimal } from "../../lib/decimal";
import { getDividendProvider, hasAlphaVantageKey } from "../../lib/dividends";
import { getFxProvider } from "../../lib/fx";
import {
  getQuoteProvider,
  getSeriesWithManualFallback,
  QuoteUnavailableError,
} from "../../lib/quotes";
import { protectedProcedure, router } from "../trpc";
import { loadCashAmount, loadStoredManualPrices } from "../valuation";
import { loadTransactions } from "./transactions";

/**
 * Series are requested a bit before the window so the baseline month-end
 * always has a previous close to carry forward, even across a long holiday.
 */
const SERIES_LEAD_DAYS = 12;

function shiftDays(day: string, delta: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, date + delta));

  return shifted.toISOString().slice(0, 10);
}

type QuotedAsset = {
  ticker: string;
  assetClass: AssetClass;
  currency: Currency;
};

/**
 * Tickers that need a price series: everything still open at the baseline
 * plus everything traded inside the window. Positions closed before the
 * window never reach a chart, so they cost no upstream request.
 */
function assetsToQuote(
  history: Awaited<ReturnType<typeof loadTransactions>>,
  baselineAsOf: string,
): QuotedAsset[] {
  const assets = new Map<string, QuotedAsset>();

  for (const position of consolidatePositions(
    filterTransactionsByAsOf(history, baselineAsOf),
  )) {
    if (isOpenQuantity(position.quantity)) {
      assets.set(position.ticker, {
        ticker: position.ticker,
        assetClass: position.assetClass,
        currency: position.currency,
      });
    }
  }

  for (const entry of history) {
    if (entry.tradedAt > baselineAsOf) {
      assets.set(entry.ticker, {
        ticker: entry.ticker,
        assetClass: entry.assetClass,
        currency: entry.currency,
      });
    }
  }

  return [...assets.values()];
}

type PerformanceInput = z.output<typeof performanceHistoryInput>;

/**
 * A payout can arrive months after its ex-date. Only Alpha Vantage publishes
 * payment dates, so without it events before the window can never pay inside.
 */
const PAYMENT_LAG_DAYS = 120;

/** Accounts whose window needs USD/BRL cannot be measured without it. */
function requireManualRate(input: PerformanceInput): void {
  if (input.fxSource === "manual" && !input.manualRate) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Provide a manual USD/BRL rate",
    });
  }
}

/** USD/BRL per day over the range, from the source the request selected. */
async function resolveRates(
  input: PerformanceInput,
  start: string,
  end: string,
): Promise<PerformanceRateLookup> {
  if (input.fxSource === "manual") {
    // A manual rate has no history, so it applies to every month.
    const manualRate = input.manualRate ?? null;
    return () => manualRate;
  }

  const fxProvider = getFxProvider(input.fxSource);

  if (!fxProvider) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: `Unknown FX source: ${input.fxSource}`,
    });
  }

  try {
    const points = await fxProvider.getSeries({
      from: "USD",
      to: "BRL",
      start,
      end,
    });
    const lookup = createSeriesLookup(points);
    const first = points[0] ?? null;

    // Days before the first published rate fall back to it, so a
    // long holiday at the window start never blanks a month.
    return (day) => (lookup(day) ?? first)?.rate ?? null;
  } catch (error) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message:
        error instanceof Error
          ? `Quote from ${FX_SOURCE_LABELS[input.fxSource]} failed: ${error.message}`
          : "Quote provider failed",
    });
  }
}

/** Dates of the window and the assets it values. Fixed income is not quoted. */
function windowOf(transactions: ConsolidationInput[], input: PerformanceInput) {
  const period = performancePeriod(
    transactions,
    input.months,
    input.afterMonth,
  );
  if (!period)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "INVALID_OPENING_MONTH",
    });
  const { snapshots, measurement } = period;
  const baseline = snapshots[0];

  return {
    snapshots,
    measurement,
    baselineAsOf: baseline.asOf,
    start: shiftDays(baseline.asOf, -SERIES_LEAD_DAYS),
    end: snapshots[snapshots.length - 1].asOf,
    assets: assetsToQuote(transactions, baseline.asOf).filter(
      (asset) => asset.assetClass !== "fixed_income",
    ),
  };
}

/** One close series per asset; an asset without one is listed in `missing`. */
async function loadPrices(
  input: PerformanceInput,
  manualPrices: Record<string, string>,
  { assets, start, end }: ReturnType<typeof windowOf>,
) {
  const provider = getQuoteProvider(input.quoteSource);
  const lookups = new Map<string, (day: string) => string | null>();
  const missing = new Set<string>();
  const manual = new Set<string>();
  const carried = new Set<string>();
  let providerFailures = 0;
  let lastProviderError: string | null = null;

  await Promise.all(
    assets.map(async (asset) => {
      try {
        const { points, manual: userPrice } = await getSeriesWithManualFallback(
          provider,
          {
            ticker: asset.ticker,
            assetClass: asset.assetClass,
            currency: asset.currency,
            start,
            end,
            manualPrice: manualPrices[asset.ticker],
          },
        );
        const lookup = createSeriesLookup(points);

        lookups.set(asset.ticker, (day) => {
          const point = lookup(day);
          if (!point) missing.add(asset.ticker);
          else if (userPrice) manual.add(asset.ticker);
          else if (point.asOf.slice(0, 7) !== day.slice(0, 7))
            carried.add(asset.ticker);
          return point?.close ?? null;
        });
      } catch (error) {
        missing.add(asset.ticker);

        if (!(error instanceof QuoteUnavailableError)) {
          providerFailures += 1;
          lastProviderError =
            error instanceof Error ? error.message : "Quote provider failed";
        }
      }
    }),
  );

  if (lookups.size === 0 && providerFailures > 0) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: lastProviderError ?? "Quote provider failed",
    });
  }

  return {
    // Resolve after replay, so even one missing opening quote is disclosed.
    coverage: () => ({
      missing: [...missing].sort(),
      manual: [...manual].sort(),
      carried: [...carried].sort(),
    }),
    priceAt: (ticker: string, day: string) =>
      lookups.get(ticker)?.(day) ?? null,
  };
}

function manualPricesOf(
  stored: Record<string, string>,
  input: PerformanceInput,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ ...stored, ...input.manualPrices }).map(
      ([ticker, price]) => [ticker.toUpperCase(), price],
    ),
  );
}

/**
 * Dividend events of the window's assets, from the provider the Dividends
 * screen uses by default. `missing` lists assets whose lookup failed and
 * `silent` those that answered without a single payout, which is normal for
 * a company that pays none but can also be a gap in the source.
 */
async function loadPayouts(
  transactions: ConsolidationInput[],
  { assets, baselineAsOf, start, end }: ReturnType<typeof windowOf>,
) {
  const provider = getDividendProvider("auto");
  const eligible = assets.filter((asset) =>
    INCOME_ASSET_CLASSES.has(asset.assetClass),
  );
  const from = hasAlphaVantageKey()
    ? shiftDays(baselineAsOf, -PAYMENT_LAG_DAYS)
    : start;
  const missing: string[] = [];
  const silent: string[] = [];
  const events = (
    await Promise.all(
      eligible.map(async (asset) => {
        try {
          const found = await provider.getDividends({
            ...asset,
            start: from,
            end,
          });

          if (found.length === 0) {
            silent.push(asset.ticker);
          }

          return found;
        } catch {
          missing.push(asset.ticker);
          return [];
        }
      }),
    )
  ).flat();

  return {
    eligible: eligible.length,
    missing: missing.sort(),
    silent: silent.sort(),
    events: attachDividendEntitlements(
      mergeDuplicatePayouts(events),
      transactions,
      end,
    ),
  };
}

/** Compounded returns and drawdown per month, as decimal strings. */
function serializeCurve(window: PortfolioReturnWindow) {
  const text = (value: bigint | null) =>
    value == null ? null : formatDecimal(value, 6);

  return {
    return: text(
      window.months.reduce<bigint | null>(
        (last, month) => month.cumulativeReturn ?? last,
        null,
      ),
    ),
    months: window.months.map((month) => ({
      key: month.key,
      cumulativeReturn: text(month.cumulativeReturn),
      drawdown: text(month.drawdown),
    })),
  };
}

export const performanceRouter = router({
  /**
   * Monthly performance history in the display currency: portfolio value,
   * contributions, time-weighted returns and the breakdown by category.
   *
   * Prices and rates are resolved as full ranges (one upstream request per
   * ticker plus one for FX), then every month end reads the last close at or
   * before its date.
   */
  history: protectedProcedure
    .input(performanceHistoryInput)
    .query(async ({ ctx, input }) => {
      const [history, storedManualPrices, cashAmount] = await Promise.all([
        loadTransactions(ctx.user.id),
        loadStoredManualPrices(ctx.user.id),
        loadCashAmount(ctx.user.id),
      ]);
      const cashBrl = cashAmount ?? "0";
      const hasCash = Number(cashBrl) !== 0;
      const window = windowOf(history, input);
      const { snapshots, assets, start, end } = window;
      const manualPrices = manualPricesOf(storedManualPrices, input);
      const needsFx =
        assets.some((asset) => asset.currency !== input.displayCurrency) ||
        history.some(
          (entry) =>
            entry.assetClass === "fixed_income" &&
            entry.currency !== input.displayCurrency,
        ) ||
        (hasCash && input.displayCurrency !== "BRL");

      // Checked before any price history is requested, so a missing manual
      // rate does not spend provider calls whose results would be discarded.
      if (needsFx) {
        requireManualRate(input);
      }

      // The FX history and the price histories are independent upstream
      // calls, so they are requested together rather than one after another.
      const [rateAt, { coverage, priceAt }] = await Promise.all([
        needsFx ? resolveRates(input, start, end) : () => null,
        loadPrices(input, manualPrices, window),
      ]);

      try {
        const built = buildPerformanceHistory({
          transactions: history,
          snapshots,
          displayCurrency: input.displayCurrency,
          priceAt,
          rateAt,
        });
        const liveRate = rateAt(end);

        if (hasCash && input.displayCurrency !== "BRL" && liveRate == null) {
          throw new Error(`No USD/BRL rate available for ${end}`);
        }

        const fixedIncome = liveFixedIncome(
          history,
          manualPrices,
          input.displayCurrency,
          liveRate,
        );
        const result = withLiveBalances(built, {
          cash: convertMoney(
            cashBrl,
            "BRL",
            input.displayCurrency,
            liveRate ?? "1",
          ),
          fixedIncome: fixedIncome.value,
          fixedIncomePositions: fixedIncome.positions,
        });

        return {
          ...result,
          measurement: window.measurement,
          quotes: {
            source: input.quoteSource,
            ...coverage(),
          },
          fx: {
            source: input.fxSource,
            usdBrlRate: result.summary.usdBrlRate,
          },
        };
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Could not build the performance history",
        });
      }
    }),

  /**
   * The same window against CDI, Ibovespa, S&P 500 and IPCA. Separate from
   * `history` so a slow or failed benchmark never holds the screen.
   *
   * Every benchmark includes the income of its assets, so the portfolio side
   * is its estimated total return, dividends included. When no dividend can
   * be read it falls back to the price return and says so in `basis`.
   */
  benchmarks: protectedProcedure
    .input(performanceBenchmarksInput)
    .query(async ({ ctx, input }) => {
      const [transactions, storedManualPrices] = await Promise.all([
        loadTransactions(ctx.user.id),
        loadStoredManualPrices(ctx.user.id),
      ]);
      const window = windowOf(transactions, input);
      const { snapshots, assets, baselineAsOf, start, end } = window;
      const needsFx = assets.some(
        (asset) => asset.currency !== input.displayCurrency,
      );

      if (needsFx) {
        requireManualRate(input);
      }

      const [rates, { priceAt, coverage }, payouts, ...series] =
        await Promise.all([
          // Without foreign assets a missing rate only costs the benchmarks
          // that need converting, not the whole comparison.
          resolveRates(input, start, end).catch((error: unknown) => {
            if (needsFx) {
              throw error;
            }

            return (() => null) satisfies PerformanceRateLookup;
          }),
          loadPrices(input, manualPricesOf(storedManualPrices, input), window),
          loadPayouts(transactions, window),
          ...BENCHMARK_IDS.map((id) =>
            BENCHMARK_PROVIDERS[id]
              .getSeries({ start, end })
              .catch((error: unknown) =>
                error instanceof BenchmarkUnavailableError
                  ? error
                  : new BenchmarkUnavailableError(
                      id,
                      "provider",
                      error instanceof Error ? error.message : "Failed",
                    ),
              ),
          ),
        ]);

      try {
        const build = {
          transactions,
          snapshots,
          displayCurrency: input.displayCurrency,
          priceAt,
          rateAt: rates,
        };
        const income = incomeFlows({
          events: payouts.events,
          after: baselineAsOf,
          until: end,
          displayCurrency: input.displayCurrency,
          rateAt: rates,
        });
        const dividendsFailed =
          payouts.eligible > 0 && payouts.missing.length === payouts.eligible;
        const price = portfolioReturnWindow(build);
        const total = dividendsFailed
          ? null
          : portfolioReturnWindow(build, income.flows);
        const compared = total ?? price;
        const unavailable = (
          id: BenchmarkId,
          reason: BenchmarkUnavailableError["reason"] | "fx",
        ) => ({ id, status: "unavailable" as const, reason });

        return {
          displayCurrency: input.displayCurrency,
          baselineAsOf,
          asOf: end,
          quotes: coverage(),
          /** Which portfolio return the benchmarks are measured against. */
          basis: total ? ("total" as const) : ("price" as const),
          price: serializeCurve(price),
          total: total && serializeCurve(total),
          dividends: {
            status: dividendsFailed
              ? ("unavailable" as const)
              : payouts.missing.length > 0
                ? ("partial" as const)
                : ("ok" as const),
            /** Gross, in the display currency. */
            received: formatDecimal(income.total, 2),
            /** Most the US would withhold if every USD payout were taxed. */
            maxUsWithholding: formatDecimal(
              mul(income.usdTotal, toDecimal(US_DIVIDEND_WITHHOLDING_RATE)),
              2,
            ),
            missing: payouts.missing,
            silent: payouts.silent,
          },
          /** A manual rate is one number, so it carries no currency move. */
          flatFx: input.fxSource === "manual",
          benchmarks: BENCHMARK_IDS.map((id, index) => {
            const result = series[index];

            if (result instanceof BenchmarkUnavailableError) {
              return unavailable(id, result.reason);
            }

            if (
              result.currency !== input.displayCurrency &&
              rates(end) == null
            ) {
              return unavailable(id, "fx");
            }

            const comparison = compareWithBenchmark(
              compared,
              convertLevels(
                benchmarkLevels(result),
                result.currency,
                input.displayCurrency,
                rates,
              ),
            );

            return comparison
              ? {
                  id,
                  status: "ok" as const,
                  /** Last day (or month start, for IPCA) the source had. */
                  dataAsOf: result.points[result.points.length - 1].asOf,
                  ...serializeComparison(comparison),
                }
              : unavailable(id, "no_data");
          }),
        };
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Could not compare the portfolio with the benchmarks",
        });
      }
    }),
});
