import type { BenchmarkId } from "@portifolio-tracker/shared";
import { BcbSgsBenchmarkProvider } from "./bcb-sgs";
import type { BenchmarkProvider } from "./provider";
import { YahooIndexBenchmarkProvider } from "./yahoo";

export { clearSgsCache } from "./bcb-sgs";
export type {
  BenchmarkFailure,
  BenchmarkLevelPoint,
  BenchmarkProvider,
  BenchmarkRatePoint,
  BenchmarkSeries,
  BenchmarkSeriesRequest,
} from "./provider";
export { BenchmarkUnavailableError } from "./provider";

/**
 * One source per benchmark. `^BVSP` is a total-return index by construction
 * and `^SP500TR` is the total-return S&P 500, so both include dividends.
 */
export const BENCHMARK_PROVIDERS: Record<BenchmarkId, BenchmarkProvider> = {
  cdi: new BcbSgsBenchmarkProvider("cdi", "BCB SGS 12", 12, "daily_rate"),
  ibovespa: new YahooIndexBenchmarkProvider(
    "ibovespa",
    "Yahoo ^BVSP",
    "^BVSP",
    "BRL",
  ),
  sp500: new YahooIndexBenchmarkProvider(
    "sp500",
    "Yahoo ^SP500TR",
    "^SP500TR",
    "USD",
  ),
  ipca: new BcbSgsBenchmarkProvider("ipca", "BCB SGS 433", 433, "monthly_rate"),
};
