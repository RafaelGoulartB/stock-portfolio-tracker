import {
  BENCHMARK_IDS,
  type BenchmarkId,
  benchmarkIdSchema,
} from "@portifolio-tracker/shared";
import { z } from "zod";
import type { RouterOutputs } from "@/lib/api";

export type BenchmarkData = RouterOutputs["performance"]["benchmarks"];
export type BenchmarkResult = BenchmarkData["benchmarks"][number];
export type ComparedBenchmark = Extract<BenchmarkResult, { status: "ok" }>;

/** Tickers and index names read the same in every language. */
export const BENCHMARK_NAMES: Record<BenchmarkId, string> = {
  cdi: "CDI",
  ibovespa: "Ibovespa",
  sp500: "S&P 500",
  ipca: "IPCA",
};

/** Color follows the benchmark, and the dash tells them apart without it. */
export const BENCHMARK_LINES: Record<
  BenchmarkId,
  { color: string; dash: string }
> = {
  cdi: { color: "var(--chart-3)", dash: "8 4" },
  ibovespa: { color: "var(--chart-2)", dash: "4 3" },
  sp500: { color: "var(--chart-8)", dash: "9 3 2 3" },
  ipca: { color: "var(--muted-foreground)", dash: "1.5 3.5" },
};

export function isCompared(entry: BenchmarkResult): entry is ComparedBenchmark {
  return entry.status === "ok";
}

const chartChoiceSchema = z.object({
  benchmarks: z.array(benchmarkIdSchema),
  basis: z.enum(["total", "price"]),
  drawdown: z.boolean(),
});

/** What the return chart draws besides the portfolio itself. */
export type ReturnChartChoice = z.infer<typeof chartChoiceSchema>;

const STORAGE_KEY = "portfolio.performance.returnChart";
const DEFAULT_CHOICE: ReturnChartChoice = {
  benchmarks: ["cdi", "ibovespa"],
  basis: "total",
  drawdown: false,
};

export function readChartChoice(): ReturnChartChoice {
  try {
    const stored = chartChoiceSchema.safeParse(
      JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"),
    );

    return stored.success ? stored.data : DEFAULT_CHOICE;
  } catch {
    return DEFAULT_CHOICE;
  }
}

export function storeChartChoice(choice: ReturnChartChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
  } catch {
    // Storage is a convenience; the choice still applies to this session.
  }
}

/** Display order, whatever order the chips were pressed in. */
export function orderedBenchmarks(ids: readonly string[]): BenchmarkId[] {
  return BENCHMARK_IDS.filter((id) => ids.includes(id));
}
