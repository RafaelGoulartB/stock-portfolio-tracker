import type { Currency } from "@portifolio-tracker/shared";
import type { BenchmarkSeries } from "../lib/benchmarks";
import {
  add,
  type Decimal,
  div,
  formatDecimal,
  isZero,
  mul,
  sub,
  toDecimal,
  ZERO,
} from "../lib/decimal";
import type { DividendEvent } from "../lib/dividends";
import { incomeDay, type PortfolioDividendEvent } from "./dividends";
import {
  compoundReturns,
  createSeriesLookup,
  type DatedFlow,
  type PerformanceRateLookup,
  type PortfolioReturnWindow,
} from "./performance";
import { convertMoney } from "./positions";

const ONE = toDecimal("1");
/** A high base keeps the rounding of a long compounded index negligible. */
const INDEX_BASE = toDecimal("100000");
const MS_PER_DAY = 86_400_000;
/**
 * Longest run without data that a holiday can explain (Carnival is five
 * days). Beyond it a daily series is stale and its month stays missing.
 */
const MAX_GAP_DAYS = 7;
/** Two providers dating one payout may disagree by a session. */
const SAME_PAYOUT_DAYS = 3;

/** Index level at the end of a day, or `null` when it is not known. */
export type BenchmarkLevelLookup = (day: string) => Decimal | null;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / MS_PER_DAY);
}

function dailyLevels(
  points: readonly { asOf: string; level: Decimal }[],
): BenchmarkLevelLookup {
  const lookup = createSeriesLookup(points);

  return (day) => {
    const point = lookup(day);

    return point && daysBetween(point.asOf, day) <= MAX_GAP_DAYS
      ? point.level
      : null;
  };
}

/** First day of the month after the one `day` falls in. */
function nextMonth(day: string): string {
  const [year, month] = day.split("-").map(Number);

  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

/**
 * Turns a benchmark into an index level per day, in its own currency.
 *
 * - Daily rates: `level(day)` compounds every rate dated up to `day`, so a
 *   month holds exactly the rates of its own business days, as BCB publishes
 *   the monthly CDI.
 * - Monthly rates: the level at a month end compounds that month; a day
 *   inside a month takes the elapsed share of its rate. A month that is not
 *   published has no level, and neither has anything after it.
 * - Closes: the last close at or before the day.
 */
export function benchmarkLevels(series: BenchmarkSeries): BenchmarkLevelLookup {
  if (series.kind === "level") {
    return dailyLevels(
      series.points.map(({ asOf, close }) => ({
        asOf,
        level: toDecimal(close),
      })),
    );
  }

  let level = INDEX_BASE;
  let previous: string | null = null;

  if (series.kind === "daily_rate") {
    const points: { asOf: string; level: Decimal }[] = [];

    for (const { asOf, rate } of series.points) {
      // Rates after a hole would hide the days that are missing.
      if (previous && daysBetween(previous, asOf) > MAX_GAP_DAYS) {
        break;
      }

      level = mul(level, add(ONE, toDecimal(rate)));
      points.push({ asOf, level });
      previous = asOf;
    }

    return dailyLevels(points);
  }

  const months = new Map<string, { open: Decimal; rate: Decimal }>();

  for (const { asOf, rate } of series.points) {
    if (previous && nextMonth(previous) !== asOf) {
      break;
    }

    months.set(asOf.slice(0, 7), { open: level, rate: toDecimal(rate) });
    level = mul(level, add(ONE, toDecimal(rate)));
    previous = asOf;
  }

  return (day) => {
    const month = months.get(day.slice(0, 7));

    if (!month) {
      return null;
    }

    const elapsed = toDecimal(day.slice(8, 10));
    const days = toDecimal(
      String(daysBetween(`${day.slice(0, 7)}-01`, nextMonth(day))),
    );

    return mul(month.open, add(ONE, div(mul(month.rate, elapsed), days)));
  };
}

/**
 * Restates levels in the display currency at each day's USD/BRL, so a
 * foreign benchmark carries the currency move exactly like a foreign asset.
 */
export function convertLevels(
  levelAt: BenchmarkLevelLookup,
  from: Currency,
  to: Currency,
  rateAt: PerformanceRateLookup,
): BenchmarkLevelLookup {
  if (from === to) {
    return levelAt;
  }

  return (day) => {
    const level = levelAt(day);
    const rate = rateAt(day);

    if (level == null || rate == null) {
      return null;
    }

    return from === "USD"
      ? mul(level, toDecimal(rate))
      : div(level, toDecimal(rate));
  };
}

export type BenchmarkMonth = {
  key: string;
  /** `null` when the benchmark has no complete data for the month. */
  monthlyReturn: Decimal | null;
  /** Compounded over the months the portfolio also has a return for. */
  cumulativeReturn: Decimal | null;
};

export type BenchmarkComparison = {
  months: BenchmarkMonth[];
  /** Last month both sides cover, `YYYY-MM`, and its valuation day. */
  through: string;
  asOf: string;
  /** False when the benchmark stops before the window does. */
  complete: boolean;
  benchmarkReturn: Decimal;
  /** The portfolio over those same months, not over the whole window. */
  portfolioReturn: Decimal;
  difference: Decimal;
  /** `null` when a flow day has no level, or the index would be overdrawn. */
  sameCashFlow: {
    benchmarkValue: Decimal;
    portfolioValue: Decimal;
    difference: Decimal;
  } | null;
};

/**
 * Compares the window with one benchmark on the same month ends.
 *
 * Returns are compounded only over the months the portfolio has a return
 * for, up to the first month the benchmark is missing.
 *
 * The same-cash-flow value buys the benchmark with the baseline value, then
 * buys or redeems it with every flow on its own day:
 * `sum(flow * level(end) / level(day))`. Dividends are flows out on both
 * sides, so neither side keeps money the other one gave back.
 *
 * `null` when no month can be compared.
 */
export function compareWithBenchmark(
  window: PortfolioReturnWindow,
  levelAt: BenchmarkLevelLookup,
): BenchmarkComparison | null {
  let previous = levelAt(window.baseline.day);
  const monthly = window.months.map((month) => {
    const start = previous;
    previous = start == null ? null : levelAt(month.asOf);

    return start == null || previous == null || start <= ZERO
      ? null
      : sub(div(previous, start), ONE);
  });
  const curve = compoundReturns(
    monthly.map((value, index) =>
      window.months[index].monthlyReturn == null ? null : value,
    ),
  );
  const last = curve.reduce(
    (found, entry, index) => (entry == null ? found : index),
    -1,
  );
  const point = curve[last];
  const end = window.months[last];

  if (!point || !end || end.cumulativeReturn == null) {
    return null;
  }

  return {
    months: window.months.map(({ key }, index) => ({
      key,
      monthlyReturn: monthly[index],
      cumulativeReturn: curve[index]?.cumulative ?? null,
    })),
    through: end.key,
    asOf: end.asOf,
    complete: last === window.months.length - 1,
    benchmarkReturn: point.cumulative,
    portfolioReturn: end.cumulativeReturn,
    difference: sub(end.cumulativeReturn, point.cumulative),
    sameCashFlow: sameCashFlow(window, last, levelAt),
  };
}

function sameCashFlow(
  window: PortfolioReturnWindow,
  last: number,
  levelAt: BenchmarkLevelLookup,
): BenchmarkComparison["sameCashFlow"] {
  const end = window.months[last];
  const endLevel = levelAt(end.asOf);

  if (endLevel == null) {
    return null;
  }

  let value = ZERO;

  for (const { day, amount } of [
    window.baseline,
    ...window.months.slice(0, last + 1).flatMap((month) => month.flows),
  ]) {
    if (isZero(amount)) {
      continue;
    }

    const level = levelAt(day);

    if (level == null || level <= ZERO) {
      return null;
    }

    value = add(value, div(mul(amount, endLevel), level));
  }

  if (value < ZERO) {
    return null;
  }

  return {
    benchmarkValue: value,
    portfolioValue: end.marketValue,
    difference: sub(end.marketValue, value),
  };
}

/**
 * One event per payout. Alpha Vantage and Yahoo can report the same payout
 * with another rounding or ex-date, which would count it twice. Yahoo's
 * amount wins because it is split-adjusted like the ledger; the other
 * source only contributes the payment date.
 */
export function mergeDuplicatePayouts(
  events: readonly DividendEvent[],
): DividendEvent[] {
  const merged = events
    .filter((event) => event.source === "yahoo")
    .map((event) => ({ ...event }));
  const matched = new Set<DividendEvent>();

  for (const event of events) {
    if (event.source === "yahoo") {
      continue;
    }

    const twin = merged.find(
      (entry) =>
        entry.source === "yahoo" &&
        entry.ticker === event.ticker &&
        entry.currency === event.currency &&
        Math.abs(daysBetween(entry.exDate, event.exDate)) <= SAME_PAYOUT_DAYS,
    );

    if (twin) {
      twin.paymentDate ??= event.paymentDate;
      matched.add(event);
    }
  }

  return [
    ...merged,
    ...events.filter(
      (event) => event.source !== "yahoo" && !matched.has(event),
    ),
  ];
}

/**
 * Gross dividends received inside `(after, until]`, in the display currency
 * at the rate of the day they arrived: the payment date when known, else the
 * ex-date. A payout still to be paid is not income yet.
 */
export function incomeFlows(input: {
  events: readonly PortfolioDividendEvent[];
  after: string;
  until: string;
  displayCurrency: Currency;
  rateAt: PerformanceRateLookup;
}): { flows: DatedFlow[]; total: Decimal; usdTotal: Decimal } {
  const flows: DatedFlow[] = [];
  let total = ZERO;
  let usdTotal = ZERO;

  for (const event of input.events) {
    const day = incomeDay(event);

    if (day <= input.after || day > input.until) {
      continue;
    }

    let amount = toDecimal(event.grossAmount);

    if (event.currency !== input.displayCurrency) {
      const rate = input.rateAt(day);

      if (rate == null) {
        throw new Error(`No USD/BRL rate available for ${day}`);
      }

      amount = toDecimal(
        convertMoney(
          event.grossAmount,
          event.currency,
          input.displayCurrency,
          rate,
        ),
      );
    }

    flows.push({ day, amount });
    total = add(total, amount);

    if (event.currency === "USD") {
      usdTotal = add(usdTotal, amount);
    }
  }

  return { flows, total, usdTotal };
}

/** Decimal strings of a comparison, as the API sends them. */
export function serializeComparison(comparison: BenchmarkComparison) {
  const rate = (value: Decimal) => formatDecimal(value, 6);
  const money = (value: Decimal) => formatDecimal(value, 2);
  const { sameCashFlow: same } = comparison;

  return {
    through: comparison.through,
    asOf: comparison.asOf,
    complete: comparison.complete,
    benchmarkReturn: rate(comparison.benchmarkReturn),
    portfolioReturn: rate(comparison.portfolioReturn),
    difference: rate(comparison.difference),
    sameCashFlow: same && {
      benchmarkValue: money(same.benchmarkValue),
      portfolioValue: money(same.portfolioValue),
      difference: money(same.difference),
    },
    months: comparison.months.map((month) => ({
      key: month.key,
      monthlyReturn:
        month.monthlyReturn == null ? null : rate(month.monthlyReturn),
      cumulativeReturn:
        month.cumulativeReturn == null ? null : rate(month.cumulativeReturn),
    })),
  };
}
