import {
  type AssetClass,
  type Currency,
  RISK_DOMINANT_WEEK_SHARE,
  RISK_FACTORS,
  RISK_GROUP_MIN_CORRELATION,
  RISK_MAX_CLOSE_AGE_DAYS,
  RISK_MAX_GROUPS,
  RISK_MONTH_WEEKS,
  RISK_SHOCKS,
  RISK_WINDOW_WEEKS,
  type RiskAsset,
  type RiskExclusion,
  type RiskFactor,
  type RiskGroupShare,
  type RiskMeasurement,
  type RiskMove,
  type RiskShare,
} from "@portifolio-tracker/shared";
import {
  add,
  type Decimal,
  div,
  formatDecimal,
  mul,
  toDecimal,
  ZERO,
} from "../lib/decimal";
import {
  compound,
  covariance,
  drawdowns,
  isFlat,
  mean,
  rankCorrelations,
  regress,
  tightGroups,
} from "./risk-stats";

const MS_PER_DAY = 86_400_000;
const WEEKS_PER_YEAR = 52;
const FRIDAY = 5;
const CASH_KEY = "cash";
const NO_CATEGORY_KEY = "none";

export type DatedClose = { asOf: string; close: string };

export type RiskHolding = {
  ticker: string;
  assetClass: AssetClass;
  currency: Currency;
  categoryId: string | null;
  /** Today's value in the display currency; `null` without a price. */
  value: string | null;
  /** Native closes, ascending; `null` when none could be loaded. */
  closes: readonly DatedClose[] | null;
};

export type RiskInput = {
  displayCurrency: Currency;
  /** From {@link riskWeekEnds}. */
  weekEnds: readonly string[];
  holdings: readonly RiskHolding[];
  /** USD/BRL closes; `null` when the source failed. */
  rates: readonly DatedClose[] | null;
  /** The rate is one manual number, so the dollar never moves. */
  flatFx: boolean;
  ibovespa: readonly DatedClose[] | null;
  sp500: readonly DatedClose[] | null;
};

function shiftDays(day: string, delta: number): string {
  return new Date(Date.parse(day) + delta * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

/**
 * Fridays of the window, ascending, ending on the last one before `today`:
 * a week still trading has no return yet. One more than the weeks measured,
 * because the first only opens the first return.
 */
export function riskWeekEnds(
  today: string,
  weeks = RISK_WINDOW_WEEKS,
): string[] {
  const sinceFriday = (new Date(today).getUTCDay() - FRIDAY + 7) % 7 || 7;
  const last = shiftDays(today, -sinceFriday);

  return Array.from({ length: weeks + 1 }, (_, index) =>
    shiftDays(last, (index - weeks) * 7),
  );
}

/** Days of history to request: enough before the first week end to close it. */
export function riskRange(weekEnds: readonly string[]): {
  start: string;
  end: string;
} {
  return {
    start: shiftDays(weekEnds[0], -RISK_MAX_CLOSE_AGE_DAYS),
    end: weekEnds[weekEnds.length - 1],
  };
}

/** Last close at or before each week end, `null` when it is too old. */
export function weeklyCloses(
  points: readonly DatedClose[],
  weekEnds: readonly string[],
): (number | null)[] {
  let next = 0;

  return weekEnds.map((weekEnd) => {
    while (next < points.length && points[next].asOf <= weekEnd) {
      next += 1;
    }

    const point = points[next - 1];

    return point && point.asOf >= shiftDays(weekEnd, -RISK_MAX_CLOSE_AGE_DAYS)
      ? Number(point.close)
      : null;
  });
}

/** Returns between consecutive levels, or `null` if any level is missing. */
function returnsOf(levels: readonly (number | null)[]): number[] | null {
  const returns: number[] = [];

  for (let i = 1; i < levels.length; i += 1) {
    const from = levels[i - 1];
    const to = levels[i];

    if (from == null || to == null || from <= 0 || to <= 0) {
      return null;
    }

    returns.push(to / from - 1);
  }

  return returns;
}

function inDisplay(
  levels: readonly (number | null)[],
  from: Currency,
  to: Currency,
  rates: readonly (number | null)[],
): (number | null)[] {
  return from === to
    ? [...levels]
    : levels.map((level, i) => {
        const rate = rates[i];

        return level == null || rate == null
          ? null
          : from === "USD"
            ? level * rate
            : level / rate;
      });
}

type Measured = RiskHolding & { amount: Decimal; returns: number[] };

const ratio = (value: number) => {
  const text = value.toFixed(8);

  return Number(text) === 0 ? "0.00000000" : text;
};

/** Sorts by share of the swings, then by weight when nothing moved. */
function byRisk(a: RiskShare, b: RiskShare): number {
  return (
    Number(b.riskShare ?? 0) - Number(a.riskShare ?? 0) ||
    Number(b.weight) - Number(a.weight)
  );
}

/**
 * How today's mix would have behaved over the past weeks: every week each
 * holding weighs what it weighs now. Real transactions play no part.
 *
 * A holding without a price for every week is left out and reported, never
 * filled in. Weights, percentages and money then refer to the measured part
 * (cash included), so nothing is extrapolated to the part left out.
 *
 * `null` when no holding besides cash can be measured.
 */
export function measureRisk(input: RiskInput): {
  excluded: RiskExclusion[];
  measurement: RiskMeasurement | null;
} {
  const { displayCurrency, weekEnds, holdings } = input;
  const rates = input.rates
    ? weeklyCloses(input.rates, weekEnds)
    : weekEnds.map(() => null);
  const completeValue = holdings.every((holding) => holding.value !== null);
  const total = holdings.reduce(
    (sum, { value }) => add(sum, toDecimal(value ?? "0")),
    ZERO,
  );
  const excluded: RiskExclusion[] = [];
  const measured: Measured[] = [];

  for (const holding of holdings) {
    const exclude = (reason: RiskExclusion["reason"], since?: string) =>
      excluded.push({
        ticker: holding.ticker,
        assetClass: holding.assetClass,
        reason,
        weight:
          !completeValue || holding.value == null || total <= ZERO
            ? null
            : formatDecimal(div(toDecimal(holding.value), total)),
        since: since ?? null,
      });

    if (holding.value == null) {
      exclude("no_price");
      continue;
    }

    // The allocation list supplies a cash row even when the balance is zero.
    if (holding.assetClass === "cash" && toDecimal(holding.value) === ZERO)
      continue;
    if (!holding.closes || holding.closes.length === 0) {
      exclude("no_history");
      continue;
    }

    const levels = weeklyCloses(holding.closes, weekEnds);
    const native = returnsOf(levels);

    if (!native) {
      const firstWeek = levels.findIndex((level) => level != null);
      const wholeSince =
        firstWeek !== 0 && !levels.slice(Math.max(firstWeek, 0)).includes(null);

      if (wholeSince || firstWeek === -1) {
        exclude("short_history", holding.closes[0].asOf);
      } else {
        exclude("gaps");
      }
      continue;
    }

    const returns = returnsOf(
      inDisplay(levels, holding.currency, displayCurrency, rates),
    );

    if (!returns) {
      exclude("fx");
      continue;
    }

    measured.push({ ...holding, amount: toDecimal(holding.value), returns });
  }

  excluded.sort(
    (a, b) =>
      Number(b.weight ?? 0) - Number(a.weight ?? 0) ||
      a.ticker.localeCompare(b.ticker),
  );

  const base = measured.reduce((sum, { amount }) => add(sum, amount), ZERO);

  if (
    base <= ZERO ||
    !measured.some((holding) => holding.assetClass !== "cash")
  ) {
    return { excluded, measurement: null };
  }

  const money = (percent: number): RiskMove => ({
    percent: ratio(percent),
    money: formatDecimal(mul(base, toDecimal(ratio(percent))), 2),
  });
  const weights = measured.map(({ amount }) =>
    Number(formatDecimal(div(amount, base))),
  );
  const portfolio = weekEnds
    .slice(1)
    .map((_, week) =>
      measured.reduce(
        (sum, { returns }, i) => sum + weights[i] * returns[week],
        0,
      ),
    );
  const variance = covariance(portfolio, portfolio);
  const flat = isFlat(variance);
  /** w · cov(r, portfolio) / var(portfolio): these add up to 1. */
  const contributions = measured.map(({ returns }, i) =>
    flat ? null : (weights[i] * covariance(returns, portfolio)) / variance,
  );
  const shareOf = (indexes: readonly number[]): RiskShare => ({
    weight: formatDecimal(
      div(
        indexes.reduce((sum, i) => add(sum, measured[i].amount), ZERO),
        base,
      ),
    ),
    riskShare: flat
      ? null
      : ratio(indexes.reduce((sum, i) => sum + (contributions[i] ?? 0), 0)),
  });
  const splitBy = (keyOf: (holding: Measured) => string): RiskGroupShare[] => {
    const groups = new Map<string, number[]>();

    measured.forEach((holding, i) => {
      const key = holding.assetClass === "cash" ? CASH_KEY : keyOf(holding);
      groups.set(key, [...(groups.get(key) ?? []), i]);
    });

    return [...groups]
      .map(([key, indexes]) => ({ key, ...shareOf(indexes) }))
      .sort(byRisk);
  };
  const assets = measured
    .map(
      ({ ticker, assetClass, currency }, i): RiskAsset => ({
        ticker,
        assetClass,
        currency,
        ...shareOf([i]),
      }),
    )
    .sort(byRisk);

  const index = input.ibovespa
    ? returnsOf(
        inDisplay(
          weeklyCloses(input.ibovespa, weekEnds),
          "BRL",
          displayCurrency,
          rates,
        ),
      )
    : null;
  const annual = (returns: readonly number[]) =>
    Math.sqrt(covariance(returns, returns) * WEEKS_PER_YEAR);
  const volatility = annual(portfolio);
  const indexVolatility = index && annual(index);
  const falls = drawdowns(compound(portfolio));
  const indexFalls = index && drawdowns(compound(index));

  return {
    excluded,
    measurement: {
      from: weekEnds[0],
      to: weekEnds[weekEnds.length - 1],
      weeks: portfolio.length,
      measuredValue: formatDecimal(base, 2),
      coverage: completeValue ? formatDecimal(div(base, total)) : null,
      volatility: ratio(volatility),
      maxDrawdown: worstFall(falls, weekEnds, money),
      worstWeek: worstRun(portfolio, 1, weekEnds, money),
      worstMonth: worstRun(portfolio, RISK_MONTH_WEEKS, weekEnds, money),
      dominantWeek: flat ? null : dominantWeek(portfolio, weekEnds),
      ibovespa:
        indexFalls && indexVolatility != null
          ? {
              volatility: ratio(indexVolatility),
              ratio:
                indexVolatility > 0
                  ? ratio(volatility / indexVolatility)
                  : null,
              maxDrawdown: ratio(Math.min(...indexFalls)),
            }
          : null,
      curve: weekEnds.map((weekEnd, i) => ({
        weekEnd,
        portfolio: ratio(falls[i]),
        ibovespa: indexFalls && ratio(indexFalls[i]),
      })),
      assets,
      byCategory: splitBy(({ categoryId }) => categoryId ?? NO_CATEGORY_KEY),
      byCurrency: splitBy(({ currency }) => currency),
      halfOfRiskIn: flat ? null : countToHalf(assets),
      ...movingTogether(measured, shareOf),
      stress: stress(
        input,
        rates,
        portfolio,
        measured.reduce(
          (sum, { currency }, i) =>
            currency === displayCurrency ? sum : sum + weights[i],
          0,
        ),
        money,
      ),
    },
  };
}

function worstFall(
  falls: readonly number[],
  weekEnds: readonly string[],
  money: (percent: number) => RiskMove,
): RiskMeasurement["maxDrawdown"] {
  const trough = falls.indexOf(Math.min(...falls));
  const peak = falls.lastIndexOf(0, trough);
  const recovered = falls.indexOf(0, trough);

  return {
    ...money(falls[trough]),
    peak: weekEnds[peak],
    trough: weekEnds[trough],
    recovered: recovered === -1 ? null : weekEnds[recovered],
  };
}

/** Worst compounded return over `length` weeks in a row. */
function worstRun(
  returns: readonly number[],
  length: number,
  weekEnds: readonly string[],
  money: (percent: number) => RiskMove,
): RiskMeasurement["worstWeek"] {
  const levels = compound(returns);
  const runs = levels.slice(length).map((level, i) => level / levels[i] - 1);
  const worst = runs.indexOf(Math.min(...runs));

  return { ...money(runs[worst]), weekEnd: weekEnds[worst + length] };
}

function dominantWeek(
  returns: readonly number[],
  weekEnds: readonly string[],
): RiskMeasurement["dominantWeek"] {
  const center = mean(returns);
  const squares = returns.map((value) => (value - center) ** 2);
  const largest = Math.max(...squares);
  const share = largest / squares.reduce((sum, value) => sum + value, 0);

  return share >= RISK_DOMINANT_WEEK_SHARE
    ? {
        weekEnd: weekEnds[squares.indexOf(largest) + 1],
        varianceShare: ratio(share),
      }
    : null;
}

function countToHalf(assets: readonly RiskAsset[]): number {
  let sum = 0;

  return (
    assets.findIndex((asset) => {
      sum += Number(asset.riskShare);
      return sum >= 0.5;
    }) + 1
  );
}

/** Holdings whose weeks look alike, heaviest group in the swings first. */
function movingTogether(
  measured: readonly Measured[],
  shareOf: (indexes: readonly number[]) => RiskShare,
): Pick<RiskMeasurement, "together" | "typicalSameDirection"> {
  // Cash has no movement of its own to share.
  const candidates = measured.flatMap((holding, i) =>
    holding.assetClass === "cash" ? [] : [i],
  );
  const series = candidates.map((i) => measured[i].returns);
  const same = (a: number, b: number) =>
    mean(series[a].map((value, week) => (value * series[b][week] > 0 ? 1 : 0)));
  const pairsOf = (indexes: readonly number[]) =>
    indexes.flatMap((a, i) => indexes.slice(i + 1).map((b) => same(a, b)));
  const every = pairsOf(series.map((_, i) => i)).sort((a, b) => a - b);

  return {
    together: tightGroups(rankCorrelations(series), RISK_GROUP_MIN_CORRELATION)
      .map((group) => {
        const indexes = group.map((entry) => candidates[entry]);

        return {
          tickers: [...indexes]
            .sort((a, b) =>
              measured[a].amount === measured[b].amount
                ? 0
                : measured[a].amount > measured[b].amount
                  ? -1
                  : 1,
            )
            .map((i) => measured[i].ticker),
          ...shareOf(indexes),
          sameDirection: ratio(mean(pairsOf(group))),
        };
      })
      .sort(byRisk)
      .slice(0, RISK_MAX_GROUPS),
    typicalSameDirection:
      every.length > 0 ? ratio(every[Math.floor(every.length / 2)]) : null,
  };
}

/**
 * Reads market shocks through one joint regression on the Ibovespa (in BRL),
 * the S&P 500 (in USD) and USD/BRL. The three move together, so separate
 * regressions would count the same fall more than once: a weak dollar would
 * even look like a gain, because Brazilian shares tend to rise with it.
 *
 * A factor without data is left out, and so is every shock that needs it.
 */
function stress(
  input: RiskInput,
  rates: readonly (number | null)[],
  portfolio: readonly number[],
  foreignWeight: number,
  money: (percent: number) => RiskMove,
): RiskMeasurement["stress"] {
  const local = (points: readonly DatedClose[] | null) =>
    points && returnsOf(weeklyCloses(points, input.weekEnds));
  const series: Record<RiskFactor, number[] | null> = {
    ibovespa: local(input.ibovespa),
    sp500: local(input.sp500),
    usdBrl: input.flatFx ? null : returnsOf(rates),
  };
  const factors = RISK_FACTORS.flatMap((id) => {
    const returns = series[id];

    return returns && !isFlat(covariance(returns, returns))
      ? [{ id, returns }]
      : [];
  });
  const fit = regress(
    factors.map(({ returns }) => returns),
    portfolio,
  );
  const betas = new Map(
    factors.map(({ id }, i) => [id, fit?.betas[i]] as const),
  );
  return {
    shocks: RISK_SHOCKS.map(({ id, moves }) => {
      let move: number | null = 0;

      for (const [factor, change] of Object.entries(moves)) {
        const beta = betas.get(factor as RiskFactor);
        move = move == null || beta == null ? null : move + beta * change;
      }

      return {
        id,
        result: move == null ? null : money(Math.max(-1, move)),
        currencyOnly:
          "usdBrl" in moves
            ? ratio(
                foreignWeight *
                  (input.displayCurrency === "BRL"
                    ? moves.usdBrl
                    : 1 / (1 + moves.usdBrl) - 1),
              )
            : null,
      };
    }),
    explained: fit?.explained == null ? null : ratio(fit.explained),
  };
}
