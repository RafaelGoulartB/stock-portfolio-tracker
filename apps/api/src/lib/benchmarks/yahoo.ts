import type { BenchmarkId, Currency } from "@portifolio-tracker/shared";
import { QuoteUnavailableError } from "../quotes";
import { loadYahooChart } from "../quotes/yahoo";
import {
  type BenchmarkProvider,
  type BenchmarkSeries,
  type BenchmarkSeriesRequest,
  BenchmarkUnavailableError,
} from "./provider";

/**
 * Index closes from the Yahoo chart client used for quotes, which already
 * caches, coalesces, retries and times out.
 */
export class YahooIndexBenchmarkProvider implements BenchmarkProvider {
  constructor(
    readonly id: BenchmarkId,
    readonly label: string,
    private readonly symbol: string,
    private readonly currency: Currency,
  ) {}

  async getSeries({
    start,
    end,
  }: BenchmarkSeriesRequest): Promise<BenchmarkSeries> {
    let points: BenchmarkSeries["points"];

    try {
      ({ points } = await loadYahooChart(this.symbol, this.symbol, start, end));
    } catch (error) {
      throw new BenchmarkUnavailableError(
        this.id,
        error instanceof QuoteUnavailableError && !error.transient
          ? "no_data"
          : "provider",
        error instanceof Error ? error.message : "Yahoo request failed",
      );
    }

    if (points.length === 0) {
      throw new BenchmarkUnavailableError(
        this.id,
        "no_data",
        `Yahoo has no ${this.symbol} close for the range`,
      );
    }

    return { currency: this.currency, kind: "level", points };
  }
}
