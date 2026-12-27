import type { BenchmarkId, Currency } from "@portifolio-tracker/shared";

/** One rate as a fraction: `0.0036` is 0.36% for that day or month. */
export type BenchmarkRatePoint = { asOf: string; rate: string };
/** One daily close of an index. */
export type BenchmarkLevelPoint = { asOf: string; close: string };

/**
 * A benchmark in its own currency, ascending by day.
 *
 * - `daily_rate`: business-day rates, `asOf` is the day the rate applies to;
 * - `monthly_rate`: `asOf` is the first day of the month the rate covers;
 * - `level`: index closes.
 */
export type BenchmarkSeries = { currency: Currency } & (
  | { kind: "daily_rate" | "monthly_rate"; points: BenchmarkRatePoint[] }
  | { kind: "level"; points: BenchmarkLevelPoint[] }
);

export type BenchmarkSeriesRequest = {
  /** Inclusive `YYYY-MM-DD` range start. */
  start: string;
  /** Inclusive `YYYY-MM-DD` range end. */
  end: string;
};

/**
 * - `provider`: the source did not answer (timeout, outage, refusal);
 * - `invalid_data`: it answered with something that cannot be trusted;
 * - `no_data`: it has nothing for the range.
 */
export type BenchmarkFailure = "provider" | "invalid_data" | "no_data";

export class BenchmarkUnavailableError extends Error {
  readonly benchmark: BenchmarkId;
  readonly reason: BenchmarkFailure;

  constructor(
    benchmark: BenchmarkId,
    reason: BenchmarkFailure,
    message: string,
  ) {
    super(message);
    this.name = "BenchmarkUnavailableError";
    this.benchmark = benchmark;
    this.reason = reason;
  }
}

/**
 * Benchmark source contract. The router depends only on this interface; a
 * failure is always a {@link BenchmarkUnavailableError}.
 */
export interface BenchmarkProvider {
  readonly id: BenchmarkId;
  readonly label: string;
  getSeries(request: BenchmarkSeriesRequest): Promise<BenchmarkSeries>;
}
