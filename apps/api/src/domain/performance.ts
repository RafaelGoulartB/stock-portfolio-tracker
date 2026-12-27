import type { AssetClass, Currency } from "@portifolio-tracker/shared";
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
import {
  type ConsolidationInput,
  consolidatePositions,
  consolidatePositionsAtEach,
  convertedCostBasis,
  convertMoney,
} from "./positions";

/** One entry of the consolidation returned for a snapshot date. */
type ConsolidatedSnapshotPosition = ReturnType<
  typeof consolidatePositions
>[number];

const MONEY_PLACES = 2;
/** Ratios (returns, weights) keep more digits than money. */
const RATE_PLACES = 6;
const ONE = toDecimal("1");
const MS_PER_DAY = 86_400_000;
const API_TIME_ZONE = "America/Sao_Paulo";

/** Today in the API timezone, `YYYY-MM-DD`. */
export function apiToday(now: Date = new Date()): string {
  // `en-CA` renders ISO-ordered calendar dates.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: API_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function dayNumber(day: string): number {
  const [year, month, date] = day.split("-").map(Number);

  return Math.floor(Date.UTC(year, month - 1, date) / MS_PER_DAY);
}

export type PerformanceSnapshotDate = {
  /** `YYYY-MM` bucket. */
  key: string;
  /** Valuation day: month end, or today for the running month. */
  asOf: string;
  /**
   * The month-end before the window. It is valued to give the first monthly
   * return a starting value, and is not part of the returned series.
   */
  baseline: boolean;
};

/**
 * `months` valuation dates ending today, preceded by one baseline month-end.
 * Calendar month boundaries are identical in every timezone, so UTC date
 * math is safe once "today" is resolved in the API timezone.
 */
export function performanceSnapshots(
  months: number,
  now: Date = new Date(),
): PerformanceSnapshotDate[] {
  const today = apiToday(now);
  const [year, month] = today.split("-").map(Number);
  const snapshots: PerformanceSnapshotDate[] = [];

  for (let back = months; back >= 0; back -= 1) {
    const first = new Date(Date.UTC(year, month - 1 - back, 1));
    const snapshotYear = first.getUTCFullYear();
    const snapshotMonth = first.getUTCMonth();
    const key = `${snapshotYear}-${String(snapshotMonth + 1).padStart(2, "0")}`;
    const lastDay = new Date(
      Date.UTC(snapshotYear, snapshotMonth + 1, 0),
    ).getUTCDate();

    snapshots.push({
      key,
      asOf: back === 0 ? today : `${key}-${String(lastDay).padStart(2, "0")}`,
      baseline: back === months,
    });
  }

  return snapshots;
}

/**
 * Keep the full ledger for cost and quantity. Only the measurement boundary
 * moves. The closing market value replaces the starting cash flow in both
 * portfolio returns and benchmarks.
 */
export function performancePeriod(
  transactions: readonly Pick<
    ConsolidationInput,
    "ticker" | "assetClass" | "tradedAt" | "side"
  >[],
  months: number,
  afterMonth?: string,
  now = new Date(),
) {
  const whole = performanceSnapshots(months, now);
  const end = whole[whole.length - 1];
  let firstDay: string | null = null;
  const opening = new Set<string>();
  for (const entry of transactions) {
    if (
      entry.side !== "buy" ||
      entry.assetClass === "fixed_income" ||
      entry.tradedAt > end.asOf
    )
      continue;
    if (firstDay === null || entry.tradedAt < firstDay) {
      firstDay = entry.tradedAt;
      opening.clear();
    }
    if (entry.tradedAt === firstDay) opening.add(entry.ticker);
  }
  const candidates = whole
    .slice(1, -1)
    .filter((close) => firstDay !== null && close.asOf >= firstDay);
  const baseline =
    afterMonth === undefined
      ? whole[0]
      : candidates.find((close) => close.key === afterMonth);
  if (!baseline) return null;

  return {
    snapshots: [
      { ...baseline, baseline: true },
      ...whole.filter((date) => date.key > baseline.key),
    ],
    measurement: {
      firstDay,
      firstDayAssets: opening.size,
      baselineAsOf: baseline.asOf,
      windowBaseline: whole[0].asOf,
      closingMonths: candidates.map((date) => date.key),
    },
  };
}

/** Native-currency close for a ticker at a day, or `null` when unquoted. */
export type PerformancePriceLookup = (
  ticker: string,
  day: string,
) => string | null;

/** BRL per 1 USD at a day, or `null` when no rate is known. */
export type PerformanceRateLookup = (day: string) => string | null;

export type PerformanceBuildInput = {
  transactions: readonly ConsolidationInput[];
  /** Ascending; the first entry must be the baseline. */
  snapshots: readonly PerformanceSnapshotDate[];
  displayCurrency: Currency;
  priceAt: PerformancePriceLookup;
  rateAt: PerformanceRateLookup;
};

export type PerformanceMonthClass = {
  assetClass: AssetClass;
  marketValue: string;
};

type PerformanceClose = {
  key: string;
  asOf: string;
  /** Portfolio value: quoted holdings plus unquoted ones carried at cost. */
  marketValue: string;
  /** Cost basis of the open positions at this snapshot. */
  investedCost: string;
  /** Part of `marketValue` that had no quote and is carried at cost. */
  costFallbackValue: string;
  /** Open result at this snapshot (`marketValue - investedCost`). */
  unrealizedPnl: string;
  openPositions: number;
  unquotedPositions: number;
  usdBrlRate: string | null;
  byAssetClass: PerformanceMonthClass[];
};

export type PerformanceMonth = PerformanceClose & {
  /** Net cash invested during the month (buys minus sell proceeds). */
  netFlow: string;
  /** Net cash invested since the start of the window. */
  cumulativeNetFlow: string;
  /** Realized result booked since the start of the window. */
  realizedPnl: string;
  /**
   * Money earned in the month: `end - start - netFlow`, the numerator of the
   * monthly return. `null` exactly when {@link monthlyReturn} is.
   */
  result: string | null;
  /** Modified Dietz return for the month, `null` when there is no base. */
  monthlyReturn: string | null;
  /** Compounded return since the start of the window. */
  cumulativeReturn: string | null;
  /** Distance from the peak of the compounded curve, `0` or negative. */
  drawdown: string | null;
};

export type PerformanceClassBreakdown = {
  assetClass: AssetClass;
  marketValue: string;
  investedCost: string;
  unrealizedPnl: string;
  /** Open result over this class' cost basis. */
  unrealizedPnlPercent: string | null;
  /** Realized result booked inside the window. */
  realizedPnl: string;
  /** Share of the portfolio value, `0`–`1`. */
  weight: string | null;
  /**
   * Open result over the whole portfolio cost basis: how many percentage
   * points of the portfolio return come from this class.
   */
  contribution: string | null;
  positions: number;
  unquotedPositions: number;
};

export type PerformanceAssetBreakdown = {
  ticker: string;
  assetClass: AssetClass;
  currency: Currency;
  marketValue: string;
  investedCost: string;
  unrealizedPnl: string;
  unrealizedPnlPercent: string | null;
  realizedPnl: string;
  contribution: string | null;
  /** True when the position is carried at cost for lack of a quote. */
  quoteMissing: boolean;
};

export type PerformanceMonthMark = {
  key: string;
  asOf: string;
  returnPercent: string;
};

/** Calendar year inside the window, built from its months with a return. */
export type PerformanceYear = {
  year: number;
  /** Months of this year that have a return; under 12 for a partial year. */
  months: number;
  /** Monthly returns compounded over those months. */
  return: string;
  /** Sum of those months' results, in the display currency. */
  result: string;
};

export type PerformanceSummary = {
  displayCurrency: Currency;
  /** First and last month of the window, `YYYY-MM`. */
  from: string;
  to: string;
  /** Valuation day of the last snapshot. */
  asOf: string;
  months: number;
  monthsWithReturn: number;
  currentValue: string;
  investedCost: string;
  /** Net cash invested inside the window. */
  netInvested: string;
  unrealizedPnl: string;
  unrealizedPnlPercent: string | null;
  /** Realized result booked inside the window. */
  realizedPnl: string;
  /** Money earned over the months with a return: the sum of their results. */
  windowResult: string | null;
  /** Time-weighted return over the window, immune to contribution timing. */
  cumulativeReturn: string | null;
  /** `cumulativeReturn` restated per year, `null` for windows under 6 months. */
  annualizedReturn: string | null;
  /**
   * Money-weighted yearly return (XIRR) over the same flows and values as
   * the time-weighted one: what the money earned, timing of every
   * contribution included. `null` under 6 months or without a solution.
   */
  moneyWeightedReturn: string | null;
  bestMonth: PerformanceMonthMark | null;
  worstMonth: PerformanceMonthMark | null;
  positiveMonths: number;
  negativeMonths: number;
  /** Deepest drop of the compounded curve, `0` or negative. */
  maxDrawdown: string | null;
  /** Open positions carried at cost at the last snapshot. */
  unquotedPositions: number;
  usdBrlRate: string | null;
  /**
   * Live cash included in today's totals, in the display currency. The
   * monthly series excludes it because deposits do not measure interest.
   */
  cashValue: string;
  /** Current fixed-income balances included in today's value, same rule. */
  fixedIncomeValue: string;
};

export type PerformanceHistory = {
  /** The preceding valuation is an anchor, never a measured month. */
  opening: PerformanceClose;
  months: PerformanceMonth[];
  years: PerformanceYear[];
  summary: PerformanceSummary;
  byAssetClass: PerformanceClassBreakdown[];
  byAsset: PerformanceAssetBreakdown[];
};

type ClassTotals = {
  marketValue: Decimal;
  investedCost: Decimal;
  realizedPnl: Decimal;
  positions: number;
  unquoted: number;
};

type TickerTotals = {
  ticker: string;
  assetClass: AssetClass;
  currency: Currency;
  marketValue: Decimal;
  investedCost: Decimal;
  realizedPnl: Decimal;
  quoteMissing: boolean;
};

type SnapshotValuation = {
  date: PerformanceSnapshotDate;
  marketValue: Decimal;
  investedCost: Decimal;
  costFallbackValue: Decimal;
  realizedPnl: Decimal;
  openPositions: number;
  unquotedPositions: number;
  usdBrlRate: string | null;
  byAssetClass: Map<AssetClass, ClassTotals>;
  byTicker: Map<string, TickerTotals>;
};

function emptyClassTotals(): ClassTotals {
  return {
    marketValue: ZERO,
    investedCost: ZERO,
    realizedPnl: ZERO,
    positions: 0,
    unquoted: 0,
  };
}

/**
 * Values every position held at `date` and aggregates the snapshot by asset
 * class and by ticker. Positions without a quote are carried at cost so the
 * value curve stays continuous; they are counted so the UI can disclose it.
 *
 * `positions` is the consolidation as of `date`, resolved once for the whole
 * window by {@link consolidatePositionsAtEach}.
 */
function valueSnapshot(
  input: PerformanceBuildInput,
  date: PerformanceSnapshotDate,
  positions: readonly ConsolidatedSnapshotPosition[],
): SnapshotValuation {
  const rate = input.rateAt(date.asOf);
  const convert = (value: string, currency: Currency): Decimal => {
    if (currency === input.displayCurrency) {
      return toDecimal(value);
    }

    if (rate == null) {
      throw new Error(`No USD/BRL rate available for ${date.asOf}`);
    }

    return toDecimal(
      convertMoney(value, currency, input.displayCurrency, rate),
    );
  };

  const valuation: SnapshotValuation = {
    date,
    marketValue: ZERO,
    investedCost: ZERO,
    costFallbackValue: ZERO,
    realizedPnl: ZERO,
    openPositions: 0,
    unquotedPositions: 0,
    usdBrlRate: rate,
    byAssetClass: new Map(),
    byTicker: new Map(),
  };

  for (const position of positions) {
    // A fixed-income balance is user-maintained and only its current value
    // is stored, so it has no month-end value; see `withLiveBalances`.
    if (position.assetClass === "fixed_income") {
      continue;
    }

    // Cost and realized results carry each trade's own USD/BRL; only trades
    // without one fall back to the snapshot day's rate.
    const basis = costBasisAt(position, input.displayCurrency, rate, date);
    const realized = roundMoney(basis.realizedPnl);
    valuation.realizedPnl = add(valuation.realizedPnl, realized);

    const open = !isZero(toDecimal(position.quantity));
    const close = open ? input.priceAt(position.ticker, date.asOf) : null;
    const investedCost = open ? roundMoney(basis.investedCost) : ZERO;
    const marketValue = open
      ? close == null
        ? investedCost
        : convert(
            formatDecimal(
              mul(toDecimal(position.quantity), toDecimal(close)),
              MONEY_PLACES,
            ),
            position.currency,
          )
      : ZERO;

    if (open) {
      valuation.openPositions += 1;
      valuation.marketValue = add(valuation.marketValue, marketValue);
      valuation.investedCost = add(valuation.investedCost, investedCost);

      if (close == null) {
        valuation.unquotedPositions += 1;
        valuation.costFallbackValue = add(
          valuation.costFallbackValue,
          investedCost,
        );
      }
    }

    const classTotals =
      valuation.byAssetClass.get(position.assetClass) ?? emptyClassTotals();
    classTotals.marketValue = add(classTotals.marketValue, marketValue);
    classTotals.investedCost = add(classTotals.investedCost, investedCost);
    classTotals.realizedPnl = add(classTotals.realizedPnl, realized);

    if (open) {
      classTotals.positions += 1;

      if (close == null) {
        classTotals.unquoted += 1;
      }
    }

    valuation.byAssetClass.set(position.assetClass, classTotals);
    valuation.byTicker.set(position.ticker, {
      ticker: position.ticker,
      assetClass: position.assetClass,
      currency: position.currency,
      marketValue,
      investedCost,
      realizedPnl: realized,
      quoteMissing: open && close == null,
    });
  }

  return valuation;
}

function roundMoney(value: Decimal): Decimal {
  return toDecimal(formatDecimal(value, MONEY_PLACES));
}

function costBasisAt(
  position: ConsolidatedSnapshotPosition,
  displayCurrency: Currency,
  rate: string | null,
  date: PerformanceSnapshotDate,
): { investedCost: Decimal; realizedPnl: Decimal } {
  try {
    return convertedCostBasis(position, displayCurrency, rate);
  } catch {
    throw new Error(`No USD/BRL rate available for ${date.asOf}`);
  }
}

/** Cash moved by one trade: fees increase a buy and reduce a sell. */
function tradeCash(entry: ConsolidationInput): Decimal {
  const gross = mul(toDecimal(entry.quantity), toDecimal(entry.price));
  const fees = toDecimal(entry.fees);

  return entry.side === "buy" ? add(gross, fees) : -sub(gross, fees);
}

/** Money put into the portfolio (positive) or taken out (negative) on a day. */
export type DatedFlow = { day: string; amount: Decimal };

type MonthFlows = { total: Decimal; weighted: Decimal; entries: DatedFlow[] };

/**
 * Share of the period `(previous, current]` left after `day`: how long money
 * moved on that day was (or was not) invested.
 */
function flowWeight(day: string, previous: string, current: string): Decimal {
  const start = dayNumber(previous);
  const span = dayNumber(current) - start;
  const elapsed = dayNumber(day) - start;

  return span <= 0
    ? ZERO
    : div(toDecimal(String(span - elapsed)), toDecimal(String(span)));
}

/**
 * Cash flows inside `(previous, current]`, converted to the display currency
 * at the rate of their own trade day and weighted by the share of the period
 * they were invested (`Modified Dietz`): a contribution on the last day of
 * the month barely counts towards the month's return base.
 */
function accumulateFlow(
  input: PerformanceBuildInput,
  flows: MonthFlows,
  entry: ConsolidationInput,
  previous: string,
  current: string,
): void {
  const native = formatDecimal(tradeCash(entry), MONEY_PLACES);
  let amount: Decimal;

  if (entry.currency === input.displayCurrency) {
    amount = toDecimal(native);
  } else {
    // The stored trade-date rate is the one the cost basis used.
    const rate =
      entry.usdBrlRate ?? input.rateAt(entry.tradedAt) ?? input.rateAt(current);

    if (rate == null) {
      throw new Error(`No USD/BRL rate available for ${entry.tradedAt}`);
    }

    amount = toDecimal(
      convertMoney(native, entry.currency, input.displayCurrency, rate),
    );
  }

  const weight = flowWeight(entry.tradedAt, previous, current);

  flows.total = add(flows.total, amount);
  flows.weighted = add(flows.weighted, mul(amount, weight));
  flows.entries.push({ day: entry.tradedAt, amount });
}

/**
 * Flows for every month of the window in one pass over the ledger. Month
 * ranges are contiguous and ascending, so each trade belongs to at most one
 * of them and the log never has to be re-scanned per month.
 *
 * `boundaries[i]` closes month `i`; `baselineAsOf` opens the first one.
 */
function monthFlowsByMonth(
  input: PerformanceBuildInput,
  baselineAsOf: string,
  boundaries: readonly string[],
): MonthFlows[] {
  const ordered = [...input.transactions].sort((a, b) =>
    a.tradedAt < b.tradedAt ? -1 : a.tradedAt > b.tradedAt ? 1 : 0,
  );
  const flows = boundaries.map<MonthFlows>(() => ({
    total: ZERO,
    weighted: ZERO,
    entries: [],
  }));
  let index = 0;

  // Trades at or before the baseline belong to no month of the window.
  while (index < ordered.length && ordered[index].tradedAt <= baselineAsOf) {
    index += 1;
  }

  let previous = baselineAsOf;

  for (let month = 0; month < boundaries.length; month += 1) {
    const current = boundaries[month];

    while (index < ordered.length && ordered[index].tradedAt <= current) {
      // Fixed income never enters a month's value, so its deposits must not
      // enter a month's flows either.
      if (ordered[index].assetClass !== "fixed_income") {
        accumulateFlow(input, flows[month], ordered[index], previous, current);
      }
      index += 1;
    }

    previous = current;
  }

  return flows;
}

/**
 * Monthly return by the Modified Dietz method:
 * `(end - start - flows) / (start + weighted flows)`. It removes the effect
 * of contribution size and timing, so compounding the months gives a
 * time-weighted return comparable to a benchmark.
 */
function modifiedDietz(
  startValue: Decimal,
  endValue: Decimal,
  flows: MonthFlows,
): Decimal | null {
  const base = add(startValue, flows.weighted);

  if (base <= ZERO) {
    return null;
  }

  return div(sub(sub(endValue, startValue), flows.total), base);
}

/** Fixed-point ratio out of `Math.pow`, used only for annualization. */
function annualize(cumulative: Decimal, months: number): string | null {
  if (months < 6) {
    return null;
  }

  const growth = Number(formatDecimal(add(ONE, cumulative), RATE_PLACES));

  if (!Number.isFinite(growth) || growth <= 0) {
    return null;
  }

  const annualized = growth ** (12 / months) - 1;

  if (!Number.isFinite(annualized)) {
    return null;
  }

  return formatDecimal(toDecimal(annualized.toFixed(RATE_PLACES)), RATE_PLACES);
}

/** Shortest span worth a yearly rate: the 6 months of {@link annualize}. */
const MIN_MONEY_WEIGHTED_DAYS = 182;
const DAYS_PER_YEAR = 365;

/**
 * Money-weighted return (XIRR): the yearly rate `r` at which every flow,
 * compounded from its own day until `endDay`, grows into `endValue`:
 * `sum(flow * (1 + r)^(days / 365)) = endValue`.
 *
 * Unlike the time-weighted return it rewards or penalizes the timing and size
 * of each contribution, so the two side by side show the effect of timing.
 * The flows stay decimal; only the root search runs on floats, because the
 * fractional powers have no exact decimal form. The result is a display
 * ratio and is never stored.
 *
 * `null` when the span is shorter than 6 months, when there is nothing
 * invested, or when no rate between -99% and +1000% a year solves it.
 */
export function moneyWeightedReturn(
  flows: readonly DatedFlow[],
  endDay: string,
  endValue: Decimal,
): string | null {
  const end = dayNumber(endDay);
  const terms = flows
    .filter((flow) => !isZero(flow.amount) && flow.day <= endDay)
    .map((flow) => ({
      years: (end - dayNumber(flow.day)) / DAYS_PER_YEAR,
      amount: Number(formatDecimal(flow.amount, MONEY_PLACES)),
    }));

  if (terms.length === 0) {
    return null;
  }

  const spanDays = Math.max(...terms.map((term) => term.years)) * DAYS_PER_YEAR;

  if (spanDays < MIN_MONEY_WEIGHTED_DAYS) {
    return null;
  }

  const target = Number(formatDecimal(endValue, MONEY_PLACES));
  const gap = (rate: number) =>
    terms.reduce(
      (sum, term) => sum + term.amount * (1 + rate) ** term.years,
      0,
    ) - target;

  let low = -0.99;
  let high = 10;
  let gapLow = gap(low);
  const gapHigh = gap(high);

  if (
    !Number.isFinite(gapLow) ||
    !Number.isFinite(gapHigh) ||
    Math.sign(gapLow) === Math.sign(gapHigh)
  ) {
    return null;
  }

  // Bisection: slower than Newton but it cannot diverge, and 200 halvings of
  // an 11-wide bracket are far below the 6 places that are reported.
  for (let step = 0; step < 200 && high - low > 1e-12; step += 1) {
    const middle = (low + high) / 2;
    const gapMiddle = gap(middle);

    if (gapMiddle === 0) {
      low = middle;
      high = middle;
      break;
    }

    if (Math.sign(gapMiddle) === Math.sign(gapLow)) {
      low = middle;
      gapLow = gapMiddle;
    } else {
      high = middle;
    }
  }

  const rate = (low + high) / 2;

  return formatDecimal(toDecimal(rate.toFixed(RATE_PLACES)), RATE_PLACES);
}

function ratio(numerator: Decimal, denominator: Decimal): string | null {
  return denominator <= ZERO
    ? null
    : formatDecimal(div(numerator, denominator), RATE_PLACES);
}

/**
 * Groups the months that have a return by calendar year, compounding their
 * returns and summing their results. Years without any return are omitted.
 */
function yearsOf(months: readonly PerformanceMonth[]): PerformanceYear[] {
  const years = new Map<
    number,
    { months: number; growth: Decimal; result: Decimal }
  >();

  for (const month of months) {
    if (month.monthlyReturn == null || month.result == null) {
      continue;
    }

    const year = Number(month.key.slice(0, 4));
    const entry = years.get(year) ?? { months: 0, growth: ONE, result: ZERO };

    entry.months += 1;
    entry.growth = mul(entry.growth, add(ONE, toDecimal(month.monthlyReturn)));
    entry.result = add(entry.result, toDecimal(month.result));
    years.set(year, entry);
  }

  return [...years.entries()]
    .sort(([left], [right]) => left - right)
    .map(([year, entry]) => ({
      year,
      months: entry.months,
      return: formatDecimal(sub(entry.growth, ONE), RATE_PLACES),
      result: formatDecimal(entry.result, MONEY_PLACES),
    }));
}

type CompoundedMonth = { cumulative: Decimal; drawdown: Decimal };

/**
 * Compounds monthly returns into the window curve and its distance from the
 * running peak. A month without a return adds no point and no growth.
 */
export function compoundReturns(
  returns: readonly (Decimal | null)[],
): (CompoundedMonth | null)[] {
  let growth = ONE;
  let peak = ONE;

  return returns.map((value) => {
    if (value == null) {
      return null;
    }

    growth = mul(growth, add(ONE, value));

    if (growth > peak) {
      peak = growth;
    }

    return {
      cumulative: sub(growth, ONE),
      drawdown: peak <= ZERO ? ZERO : sub(div(growth, peak), ONE),
    };
  });
}

type WindowValuation = {
  baseline: SnapshotValuation;
  months: { valuation: SnapshotValuation; flows: MonthFlows }[];
};

/**
 * Values every snapshot of the window and assigns its cash flows. One walk
 * of the ledger resolves every month end, and one more every month's flows.
 */
function valueWindow(input: PerformanceBuildInput): WindowValuation {
  const [baseline, ...window] = input.snapshots;

  if (!baseline || window.length === 0) {
    throw new Error("A performance window needs a baseline and one month");
  }

  const consolidations = consolidatePositionsAtEach(
    input.transactions,
    input.snapshots.map((snapshot) => snapshot.asOf),
  );
  const flowsByMonth = monthFlowsByMonth(
    input,
    baseline.asOf,
    window.map((snapshot) => snapshot.asOf),
  );

  return {
    baseline: valueSnapshot(input, baseline, consolidations[0]),
    months: window.map((date, index) => ({
      valuation: valueSnapshot(input, date, consolidations[index + 1]),
      flows: flowsByMonth[index],
    })),
  };
}

export type PortfolioReturnMonth = {
  key: string;
  asOf: string;
  /** Quoted holdings, without cash and fixed income. */
  marketValue: Decimal;
  /** Money that entered (+) or left (-) in the month, income included. */
  flows: DatedFlow[];
  monthlyReturn: Decimal | null;
  cumulativeReturn: Decimal | null;
  drawdown: Decimal | null;
};

/** The window as a benchmark needs it: values, dated flows and returns. */
export type PortfolioReturnWindow = {
  /** The baseline month-end value, as money invested on that day. */
  baseline: DatedFlow;
  months: PortfolioReturnMonth[];
};

/**
 * Monthly returns of the window with `income` (dividends in the display
 * currency, on the day they were received) treated as money the portfolio
 * paid out: `(end - start - trades + income) / (start + weighted flows)`.
 *
 * Holdings are worth less after a payout and the cash is not a holding, so
 * paying it out is the only place income is counted. A buy funded by a
 * dividend cancels against it instead of reading as new money. Without
 * income the returns are exactly those of {@link buildPerformanceHistory}.
 */
export function portfolioReturnWindow(
  input: PerformanceBuildInput,
  income: readonly DatedFlow[] = [],
): PortfolioReturnWindow {
  const { baseline, months } = valueWindow(input);
  let previous = baseline;
  const measured = months.map(({ valuation, flows }) => {
    const start = previous.date.asOf;
    const end = valuation.date.asOf;
    const all: MonthFlows = { ...flows, entries: [...flows.entries] };

    for (const { day, amount } of income) {
      if (day > start && day <= end) {
        all.total = sub(all.total, amount);
        all.weighted = sub(
          all.weighted,
          mul(amount, flowWeight(day, start, end)),
        );
        all.entries.push({ day, amount: -amount });
      }
    }

    const monthlyReturn = modifiedDietz(
      previous.marketValue,
      valuation.marketValue,
      all,
    );

    previous = valuation;
    return { valuation, flows: all.entries, monthlyReturn };
  });
  const curve = compoundReturns(measured.map((month) => month.monthlyReturn));

  return {
    baseline: { day: baseline.date.asOf, amount: baseline.marketValue },
    months: measured.map(({ valuation, flows, monthlyReturn }, index) => ({
      key: valuation.date.key,
      asOf: valuation.date.asOf,
      marketValue: valuation.marketValue,
      flows,
      monthlyReturn,
      cumulativeReturn: curve[index]?.cumulative ?? null,
      drawdown: curve[index]?.drawdown ?? null,
    })),
  };
}

function serializeClose(valuation: SnapshotValuation): PerformanceClose {
  const { date } = valuation;
  return {
    key: date.key,
    asOf: date.asOf,
    marketValue: formatDecimal(valuation.marketValue, MONEY_PLACES),
    investedCost: formatDecimal(valuation.investedCost, MONEY_PLACES),
    costFallbackValue: formatDecimal(valuation.costFallbackValue, MONEY_PLACES),
    unrealizedPnl: formatDecimal(
      sub(valuation.marketValue, valuation.investedCost),
      MONEY_PLACES,
    ),
    openPositions: valuation.openPositions,
    unquotedPositions: valuation.unquotedPositions,
    usdBrlRate: valuation.usdBrlRate,
    byAssetClass: [...valuation.byAssetClass.entries()]
      .filter(([, totals]) => !isZero(totals.marketValue))
      .map(([assetClass, totals]) => ({
        assetClass,
        marketValue: formatDecimal(totals.marketValue, MONEY_PLACES),
      }))
      .sort((a, b) => a.assetClass.localeCompare(b.assetClass)),
  };
}

/**
 * Turns a transaction log into a monthly performance history: portfolio
 * value, contributions, open and realized results, per-month time-weighted
 * returns, the compounded curve with its drawdown, and the current
 * breakdown by asset class and by asset.
 *
 * Every valuation is done in the display currency at the rate of the
 * snapshot day, so the curve reflects what the portfolio was worth to the
 * user at each month end, FX moves included.
 */
export function buildPerformanceHistory(
  input: PerformanceBuildInput,
): PerformanceHistory {
  const { baseline: baselineValuation, months: valued } = valueWindow(input);
  const baseline = baselineValuation.date;
  const window = valued.map((month) => month.valuation.date);
  const starts = [baselineValuation, ...valued.map((month) => month.valuation)];
  const returns = valued.map(({ valuation, flows }, index) =>
    modifiedDietz(starts[index].marketValue, valuation.marketValue, flows),
  );
  const curve = compoundReturns(returns);
  const months: PerformanceMonth[] = [];

  let cumulativeFlow = ZERO;
  let maxDrawdown: Decimal | null = null;
  let windowResult = ZERO;
  let monthsWithReturn = 0;
  let positiveMonths = 0;
  let negativeMonths = 0;
  let best: PerformanceMonthMark | null = null;
  let worst: PerformanceMonthMark | null = null;
  let windowReturn = ZERO;
  let last = baselineValuation;

  for (const [monthIndex, { valuation, flows }] of valued.entries()) {
    const date = valuation.date;
    const previous = starts[monthIndex];
    const monthlyReturn = returns[monthIndex];
    const point = curve[monthIndex];

    cumulativeFlow = add(cumulativeFlow, flows.total);

    let cumulativeReturn: string | null = null;
    let drawdown: string | null = null;
    let result: Decimal | null = null;

    if (monthlyReturn != null && point != null) {
      monthsWithReturn += 1;
      result = sub(
        sub(valuation.marketValue, previous.marketValue),
        flows.total,
      );
      windowResult = add(windowResult, result);
      windowReturn = point.cumulative;

      if (maxDrawdown == null || point.drawdown < maxDrawdown) {
        maxDrawdown = point.drawdown;
      }

      const mark: PerformanceMonthMark = {
        key: date.key,
        asOf: date.asOf,
        returnPercent: formatDecimal(monthlyReturn, RATE_PLACES),
      };

      if (monthlyReturn > ZERO) {
        positiveMonths += 1;
      } else if (monthlyReturn < ZERO) {
        negativeMonths += 1;
      }

      if (!best || monthlyReturn > toDecimal(best.returnPercent)) {
        best = mark;
      }

      if (!worst || monthlyReturn < toDecimal(worst.returnPercent)) {
        worst = mark;
      }

      cumulativeReturn = formatDecimal(point.cumulative, RATE_PLACES);
      drawdown = formatDecimal(point.drawdown, RATE_PLACES);
    }

    months.push({
      ...serializeClose(valuation),
      netFlow: formatDecimal(flows.total, MONEY_PLACES),
      cumulativeNetFlow: formatDecimal(cumulativeFlow, MONEY_PLACES),
      realizedPnl: formatDecimal(
        sub(valuation.realizedPnl, baselineValuation.realizedPnl),
        MONEY_PLACES,
      ),
      result: result == null ? null : formatDecimal(result, MONEY_PLACES),
      monthlyReturn:
        monthlyReturn == null
          ? null
          : formatDecimal(monthlyReturn, RATE_PLACES),
      cumulativeReturn,
      drawdown,
    });

    last = valuation;
  }

  const unrealized = sub(last.marketValue, last.investedCost);
  const windowRealized = sub(last.realizedPnl, baselineValuation.realizedPnl);

  const byAssetClass: PerformanceClassBreakdown[] = [
    ...last.byAssetClass.entries(),
  ]
    .filter(
      ([, totals]) =>
        !isZero(totals.marketValue) ||
        !isZero(totals.investedCost) ||
        !isZero(totals.realizedPnl),
    )
    .map(([assetClass, totals]) => {
      const classUnrealized = sub(totals.marketValue, totals.investedCost);
      const baselineRealized =
        baselineValuation.byAssetClass.get(assetClass)?.realizedPnl ?? ZERO;

      return {
        assetClass,
        marketValue: formatDecimal(totals.marketValue, MONEY_PLACES),
        investedCost: formatDecimal(totals.investedCost, MONEY_PLACES),
        unrealizedPnl: formatDecimal(classUnrealized, MONEY_PLACES),
        unrealizedPnlPercent: ratio(classUnrealized, totals.investedCost),
        realizedPnl: formatDecimal(
          sub(totals.realizedPnl, baselineRealized),
          MONEY_PLACES,
        ),
        weight: ratio(totals.marketValue, last.marketValue),
        contribution: ratio(classUnrealized, last.investedCost),
        positions: totals.positions,
        unquotedPositions: totals.unquoted,
      };
    })
    .sort((a, b) => Number(b.marketValue) - Number(a.marketValue));

  const byAsset: PerformanceAssetBreakdown[] = [...last.byTicker.values()]
    .filter(
      (totals) =>
        !isZero(totals.marketValue) ||
        !isZero(totals.investedCost) ||
        !isZero(totals.realizedPnl),
    )
    .map((totals) => {
      const assetUnrealized = sub(totals.marketValue, totals.investedCost);
      const baselineRealized =
        baselineValuation.byTicker.get(totals.ticker)?.realizedPnl ?? ZERO;

      return {
        ticker: totals.ticker,
        assetClass: totals.assetClass,
        currency: totals.currency,
        marketValue: formatDecimal(totals.marketValue, MONEY_PLACES),
        investedCost: formatDecimal(totals.investedCost, MONEY_PLACES),
        unrealizedPnl: formatDecimal(assetUnrealized, MONEY_PLACES),
        unrealizedPnlPercent: ratio(assetUnrealized, totals.investedCost),
        realizedPnl: formatDecimal(
          sub(totals.realizedPnl, baselineRealized),
          MONEY_PLACES,
        ),
        contribution: ratio(assetUnrealized, last.investedCost),
        quoteMissing: totals.quoteMissing,
      };
    })
    .sort((a, b) => Number(b.unrealizedPnl) - Number(a.unrealizedPnl));

  const first = window[0];
  const lastMonth = window[window.length - 1];
  // The baseline value enters as if contributed on the baseline day, so a
  // window that starts with holdings is measured exactly like the TWR.
  const moneyFlows: DatedFlow[] = [
    { day: baseline.asOf, amount: baselineValuation.marketValue },
    ...valued.flatMap((month) => month.flows.entries),
  ];

  return {
    opening: serializeClose(baselineValuation),
    months,
    years: yearsOf(months),
    summary: {
      displayCurrency: input.displayCurrency,
      from: first.key,
      to: lastMonth.key,
      asOf: lastMonth.asOf,
      months: window.length,
      monthsWithReturn,
      currentValue: formatDecimal(last.marketValue, MONEY_PLACES),
      investedCost: formatDecimal(last.investedCost, MONEY_PLACES),
      netInvested: formatDecimal(cumulativeFlow, MONEY_PLACES),
      unrealizedPnl: formatDecimal(unrealized, MONEY_PLACES),
      unrealizedPnlPercent: ratio(unrealized, last.investedCost),
      realizedPnl: formatDecimal(windowRealized, MONEY_PLACES),
      windowResult:
        monthsWithReturn === 0
          ? null
          : formatDecimal(windowResult, MONEY_PLACES),
      cumulativeReturn:
        monthsWithReturn === 0
          ? null
          : formatDecimal(windowReturn, RATE_PLACES),
      annualizedReturn:
        monthsWithReturn === 0
          ? null
          : annualize(windowReturn, monthsWithReturn),
      moneyWeightedReturn: moneyWeightedReturn(
        moneyFlows,
        lastMonth.asOf,
        last.marketValue,
      ),
      bestMonth: best,
      worstMonth: worst,
      positiveMonths,
      negativeMonths,
      maxDrawdown:
        maxDrawdown == null ? null : formatDecimal(maxDrawdown, RATE_PLACES),
      unquotedPositions: last.unquotedPositions,
      usdBrlRate: last.usdBrlRate,
      cashValue: formatDecimal(ZERO, MONEY_PLACES),
      fixedIncomeValue: formatDecimal(ZERO, MONEY_PLACES),
    },
    byAssetClass,
    byAsset,
  };
}

/**
 * Today's fixed-income balances in the display currency: quantity times the
 * stored manual value, or the remaining cost when no value was ever set.
 */
export function liveFixedIncome(
  transactions: readonly ConsolidationInput[],
  manualPrices: Readonly<Record<string, string>>,
  displayCurrency: Currency,
  usdBrlRate: string | null,
): { value: string; positions: number } {
  let value = ZERO;
  let positions = 0;

  for (const position of consolidatePositions(transactions)) {
    if (
      position.assetClass !== "fixed_income" ||
      isZero(toDecimal(position.quantity))
    ) {
      continue;
    }

    const price = manualPrices[position.ticker];
    const native =
      price === undefined
        ? position.investedCost
        : formatDecimal(
            mul(toDecimal(position.quantity), toDecimal(price)),
            MONEY_PLACES,
          );

    if (position.currency !== displayCurrency && usdBrlRate === null) {
      throw new Error("No USD/BRL rate available for fixed income");
    }

    value = add(
      value,
      toDecimal(
        convertMoney(
          native,
          position.currency,
          displayCurrency,
          usdBrlRate ?? "1",
        ),
      ),
    );
    positions += 1;
  }

  return { value: formatDecimal(value, MONEY_PLACES), positions };
}

/** Current balances that only exist as today's value, in the display currency. */
export type LiveBalances = {
  /** The BRL cash balance, converted. */
  cash: string;
  /** Sum of the current fixed-income balances. */
  fixedIncome: string;
  fixedIncomePositions: number;
};

/**
 * Adds balances that have no history to today's totals so they match the
 * Positions screen. Cash joins the value, the cost basis and the
 * open-result percent base with a zero result. Fixed income joins the
 * value only: it is user-maintained, so it never enters a calculated return.
 *
 * The monthly series stays free of both: back-filling today's balance into
 * past month ends, or letting it appear in the last one, would read as a
 * return nobody earned.
 */
export function withLiveBalances(
  history: PerformanceHistory,
  live: LiveBalances,
): PerformanceHistory {
  const cash = toDecimal(live.cash);
  const fixedIncome = toDecimal(live.fixedIncome);

  if (isZero(cash) && isZero(fixedIncome)) {
    return history;
  }

  const { summary } = history;
  const value = add(toDecimal(summary.currentValue), add(cash, fixedIncome));
  const cost = add(toDecimal(summary.investedCost), cash);
  const unrealized = toDecimal(summary.unrealizedPnl);
  const zeroMoney = formatDecimal(ZERO, MONEY_PLACES);
  const extraClasses: PerformanceClassBreakdown[] = [];

  if (!isZero(cash)) {
    const money = formatDecimal(cash, MONEY_PLACES);
    extraClasses.push({
      assetClass: "cash",
      marketValue: money,
      investedCost: money,
      unrealizedPnl: zeroMoney,
      unrealizedPnlPercent: formatDecimal(ZERO, RATE_PLACES),
      realizedPnl: zeroMoney,
      weight: null,
      contribution: formatDecimal(ZERO, RATE_PLACES),
      positions: 1,
      unquotedPositions: 0,
    });
  }

  if (!isZero(fixedIncome)) {
    const money = formatDecimal(fixedIncome, MONEY_PLACES);
    // No return is calculated for a user-maintained balance.
    extraClasses.push({
      assetClass: "fixed_income",
      marketValue: money,
      investedCost: money,
      unrealizedPnl: zeroMoney,
      unrealizedPnlPercent: null,
      realizedPnl: zeroMoney,
      weight: null,
      contribution: null,
      positions: live.fixedIncomePositions,
      unquotedPositions: 0,
    });
  }

  return {
    ...history,
    summary: {
      ...summary,
      currentValue: formatDecimal(value, MONEY_PLACES),
      investedCost: formatDecimal(cost, MONEY_PLACES),
      unrealizedPnlPercent: ratio(unrealized, cost),
      cashValue: formatDecimal(cash, MONEY_PLACES),
      fixedIncomeValue: formatDecimal(fixedIncome, MONEY_PLACES),
    },
    byAssetClass: [...history.byAssetClass, ...extraClasses]
      .map((entry) => ({
        ...entry,
        weight: ratio(toDecimal(entry.marketValue), value),
        contribution:
          entry.assetClass === "fixed_income"
            ? null
            : ratio(toDecimal(entry.unrealizedPnl), cost),
      }))
      .sort((a, b) => Number(b.marketValue) - Number(a.marketValue)),
    byAsset: history.byAsset.map((entry) => ({
      ...entry,
      contribution: ratio(toDecimal(entry.unrealizedPnl), cost),
    })),
  };
}

/**
 * Lookup over an ascending dated series: returns the last value at or
 * before `day`, which resolves month ends that fall on weekends or holidays
 * to the previous session. Days before the series start have no value.
 */
export function createSeriesLookup<T extends { asOf: string }>(
  points: readonly T[],
): (day: string) => T | null {
  const sorted = [...points].sort((a, b) => a.asOf.localeCompare(b.asOf));

  return (day: string) => {
    let low = 0;
    let high = sorted.length - 1;
    let found: T | null = null;

    while (low <= high) {
      const middle = (low + high) >> 1;
      const candidate = sorted[middle];

      if (candidate.asOf <= day) {
        found = candidate;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }

    return found;
  };
}
