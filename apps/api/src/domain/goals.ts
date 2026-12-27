import type {
  ContributionAdjustment,
  Currency,
  GoalScenario,
  GoalTargetKind,
} from "@portifolio-tracker/shared";
import { GOAL_MAX_YEARS } from "@portifolio-tracker/shared";
import {
  add,
  type Decimal,
  div,
  formatDecimal,
  mul,
  sub,
  toDecimal,
  ZERO,
} from "../lib/decimal";
import {
  type ConsolidationInput,
  convertMoney,
  tradeCashTotal,
} from "./positions";

const MONEY_PLACES = 2;
const RATE_PLACES = 6;
const ONE = toDecimal("1");
const CENT = toDecimal("0.01");
const TWELVE = toDecimal("12");
const MONTHS_PER_YEAR = 12;
/** Shortest chart, so a goal already in reach still shows a trajectory. */
const MIN_HORIZON_MONTHS = 10 * MONTHS_PER_YEAR;
/** Chart length when the base scenario never reaches the goal. */
const UNREACHED_HORIZON_MONTHS = 30 * MONTHS_PER_YEAR;
const MAX_MONTHS = GOAL_MAX_YEARS * MONTHS_PER_YEAR;

/** `YYYY-MM` of a `YYYY-MM-DD` day. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** `YYYY-MM` shifted by `count` months. */
export function addMonths(month: string, count: number): string {
  const [year, index] = month.split("-").map(Number);
  const total = year * MONTHS_PER_YEAR + (index - 1) + count;
  const shiftedYear = Math.floor(total / MONTHS_PER_YEAR);
  const shiftedMonth = (total % MONTHS_PER_YEAR) + 1;

  return `${String(shiftedYear).padStart(4, "0")}-${String(shiftedMonth).padStart(2, "0")}`;
}

/** Whole months from `from` to `to`, negative when `to` is earlier. */
export function monthsBetween(from: string, to: string): number {
  const [fromYear, fromMonth] = from.split("-").map(Number);
  const [toYear, toMonth] = to.split("-").map(Number);

  return (toYear - fromYear) * MONTHS_PER_YEAR + (toMonth - fromMonth);
}

// --- Contributions ---------------------------------------------------------

export type ContributionMonth = {
  /** `YYYY-MM`. */
  key: string;
  /** Net purchases, recorded cash flows and the optional statement correction. */
  amount: string;
};

export type ContributionYear = { year: number; amount: string };

export type ContributionHistory = {
  displayCurrency: Currency;
  /** Every month from the first trade to the current one, ascending. */
  months: ContributionMonth[];
  years: ContributionYear[];
  /** The last complete months before the current one, up to twelve. */
  recent: {
    months: number;
    total: string;
    /** `null` while no month is complete yet. */
    monthlyAverage: string | null;
    /** Months among them with a positive net contribution. */
    monthsWithContribution: number;
  };
  currentMonthKey: string;
  adjustments: (ContributionAdjustment & {
    /** Both the subtotal and reconciled net use the original statement currency. */
    estimate: string;
    net: string;
    /** Whole reconciled month converted once into the display currency. */
    converted: string | null;
  })[];
  incompleteMonths: string[];
  estimatedMonths: string[];
  /** The running month so far. */
  currentMonth: string;
  /** Foreign trades without their own rate, converted at today's rate. */
  approximatedTrades: number;
  /** Foreign trades left out because no rate is known at all. */
  unconvertedTrades: number;
  approximatedCash: number;
  unconvertedCash: number;
  currentMonthIncomplete: boolean;
  /** At least one current-month entry uses today's FX as a fallback. */
  currentMonthEstimated: boolean;
};

/**
 * A net sale can be a withdrawal for living expenses. It never increases a
 * planned savings budget. A partial month cannot support a suggested amount.
 */
export function remainingMonthlyContribution(
  planned: string | null,
  history: Pick<ContributionHistory, "currentMonth" | "currentMonthIncomplete">,
): string | null {
  if (planned === null || history.currentMonthIncomplete) return null;
  const budget = toDecimal(planned);
  if (budget <= ZERO) return null;
  const net = toDecimal(history.currentMonth);
  const available =
    net <= ZERO ? budget : net >= budget ? ZERO : sub(budget, net);
  return formatDecimal(available, MONEY_PLACES);
}

export type ContributionHistoryInput = {
  transactions: readonly Pick<
    ConsolidationInput,
    | "currency"
    | "side"
    | "quantity"
    | "price"
    | "fees"
    | "tradedAt"
    | "usdBrlRate"
  >[];
  adjustments?: readonly ContributionAdjustment[];
  cashMovements?: readonly {
    appliedOn: string;
    amountBrl: string;
    usdBrlRate: string | null;
  }[];
  displayCurrency: Currency;
  /** Today's BRL per USD, the fallback for trades without their own rate. */
  usdBrlRate: string | null;
  /** `YYYY-MM-DD` in the API timezone. */
  today: string;
};

/**
 * New money put into the portfolio per month, derived from the trade log:
 * every buy (with fees) adds, every sale's net proceeds subtract. All asset
 * classes count, fixed income included, because a deposit there is new
 * money too.
 *
 * An explicit addition counts. Spending previously invested cash offsets
 * purchases in the same month. Balance corrections never count.
 * This still cannot tell a sale reinvested next month from a
 * withdrawal followed by a new contribution, nor reinvested dividends from
 * fresh money; month totals are honest about trades, not about the bank.
 */
function ledgerByMonth(
  input: ContributionHistoryInput,
  statements?: ReadonlyMap<string, ContributionAdjustment>,
) {
  const byMonth = new Map<string, Decimal>();
  let approximatedTrades = 0;
  let unconvertedTrades = 0;
  const incomplete = new Set<string>();
  const estimated = new Set<string>();
  let approximatedCash = 0;
  let unconvertedCash = 0;

  for (const flow of input.cashMovements ?? []) {
    if (flow.appliedOn > input.today) continue;
    const key = monthOf(flow.appliedOn);
    let delta = toDecimal(flow.amountBrl);
    const statement = statements?.get(key);
    if ((statement?.currency ?? input.displayCurrency) === "USD") {
      const rate = flow.usdBrlRate ?? statement?.usdBrlRate ?? input.usdBrlRate;
      if (rate === null) {
        unconvertedCash++;
        incomplete.add(key);
        continue;
      }
      if (flow.usdBrlRate === null) {
        approximatedCash++;
        estimated.add(key);
      }
      delta = div(delta, toDecimal(rate));
    }
    byMonth.set(key, add(byMonth.get(key) ?? ZERO, delta));
  }

  for (const entry of input.transactions) {
    if (entry.tradedAt > input.today) {
      continue;
    }

    const key = monthOf(entry.tradedAt);
    const statement = statements?.get(key);
    const currency = statement?.currency ?? input.displayCurrency;
    const native = tradeCashTotal(entry);
    let amount: Decimal;

    if (entry.currency === currency) {
      amount = toDecimal(native);
    } else {
      const rate =
        entry.usdBrlRate ?? statement?.usdBrlRate ?? input.usdBrlRate;

      if (rate == null) {
        unconvertedTrades += 1;
        incomplete.add(key);
        continue;
      }

      if (entry.usdBrlRate == null) {
        approximatedTrades += 1;
        estimated.add(key);
      }

      amount = toDecimal(convertMoney(native, entry.currency, currency, rate));
    }

    const signed = entry.side === "buy" ? amount : -amount;

    byMonth.set(key, add(byMonth.get(key) ?? ZERO, signed));
  }

  return {
    byMonth,
    estimated,
    incomplete,
    approximatedTrades,
    unconvertedTrades,
    approximatedCash,
    unconvertedCash,
  };
}

/** Recheck the exact subtotal shown in the editor, without an earlier correction. */
export function contributionEstimate(
  input: ContributionHistoryInput,
  month: string,
) {
  const { byMonth, incomplete } = ledgerByMonth(input);
  return incomplete.has(month)
    ? null
    : formatDecimal(byMonth.get(month) ?? ZERO, MONEY_PLACES);
}

/** A difference, so later trades are counted and no imported holding is rewritten. */
export function contributionDifference(actualNet: string, estimate: string) {
  return formatDecimal(
    sub(toDecimal(actualNet), toDecimal(estimate)),
    MONEY_PLACES,
  );
}

/**
 * Treat the plan's currency as the unit of the savings decision. Converting
 * each receipt directly for a foreign display can make a fully funded month
 * appear short. Reuse the same flow rules on this month only.
 */
export function monthlyBudget(
  input: ContributionHistoryInput,
  history: ContributionHistory,
  goal: { currency: Currency; monthlyContribution: string },
) {
  const key = history.currentMonthKey;
  const source =
    goal.currency === input.displayCurrency
      ? history
      : contributionHistory({
          ...input,
          displayCurrency: goal.currency,
          transactions: input.transactions.filter(
            (entry) => monthOf(entry.tradedAt) === key,
          ),
          cashMovements: input.cashMovements?.filter(
            (entry) => monthOf(entry.appliedOn) === key,
          ),
          adjustments: input.adjustments?.filter(
            (entry) => entry.month === key,
          ),
        });
  const toDisplay = (value: string | null) =>
    value === null
      ? null
      : goal.currency === input.displayCurrency
        ? value
        : input.usdBrlRate
          ? convertMoney(
              value,
              goal.currency,
              input.displayCurrency,
              input.usdBrlRate,
            )
          : null;
  const nativeAmount = source.currentMonthIncomplete
    ? null
    : source.currentMonth;
  return {
    nativeAmount,
    amount: toDisplay(nativeAmount),
    estimated: source.currentMonthEstimated,
    remaining: toDisplay(
      remainingMonthlyContribution(goal.monthlyContribution, source),
    ),
  };
}

export function contributionHistory(
  input: ContributionHistoryInput,
): ContributionHistory {
  const currentMonth = monthOf(input.today);
  const {
    byMonth,
    estimated,
    incomplete,
    approximatedTrades,
    unconvertedTrades,
    approximatedCash,
    unconvertedCash,
  } = ledgerByMonth(
    input,
    new Map(input.adjustments?.map((entry) => [entry.month, entry])),
  );
  const adjustments: ContributionHistory["adjustments"] = [];
  for (const adjustment of input.adjustments ?? []) {
    const key = adjustment.month;
    if (key > currentMonth) continue;
    const estimate = formatDecimal(byMonth.get(key) ?? ZERO, MONEY_PLACES);
    // The statement reconciles a whole month. Converting its signed difference
    // alone mixes the statement FX with individual trade rates a second time.
    const net = formatDecimal(
      add(toDecimal(estimate), toDecimal(adjustment.amount)),
      MONEY_PLACES,
    );
    const rate = adjustment.usdBrlRate ?? input.usdBrlRate;
    const foreign = adjustment.currency !== input.displayCurrency;
    const converted =
      foreign && !rate
        ? null
        : convertMoney(
            net,
            adjustment.currency,
            input.displayCurrency,
            rate ?? "1",
          );
    adjustments.push({ ...adjustment, estimate, net, converted });
    if (converted === null) {
      byMonth.delete(key);
      incomplete.add(key);
      continue;
    }
    if (foreign && !adjustment.usdBrlRate) estimated.add(key);
    byMonth.set(key, toDecimal(converted));
  }

  let firstMonth: string | null = null;
  for (const key of byMonth.keys())
    if (firstMonth === null || key < firstMonth) firstMonth = key;
  const months: ContributionMonth[] = [];

  if (firstMonth !== null) {
    const count = Math.max(0, monthsBetween(firstMonth, currentMonth));

    for (let offset = 0; offset <= count; offset += 1) {
      const key = addMonths(firstMonth, offset);

      months.push({
        key,
        amount: formatDecimal(byMonth.get(key) ?? ZERO, MONEY_PLACES),
      });
    }
  }

  const years = new Map<number, Decimal>();

  for (const month of months) {
    const year = Number(month.key.slice(0, 4));

    years.set(year, add(years.get(year) ?? ZERO, toDecimal(month.amount)));
  }

  const complete = months.filter((month) => month.key < currentMonth);
  const recent = complete.slice(-MONTHS_PER_YEAR);
  const recentTotal = recent.reduce(
    (total, month) => add(total, toDecimal(month.amount)),
    ZERO,
  );

  return {
    displayCurrency: input.displayCurrency,
    months,
    years: [...years.entries()]
      .sort(([left], [right]) => left - right)
      .map(([year, amount]) => ({
        year,
        amount: formatDecimal(amount, MONEY_PLACES),
      })),
    recent: {
      months: recent.length,
      total: formatDecimal(recentTotal, MONEY_PLACES),
      monthlyAverage:
        recent.length === 0
          ? null
          : formatDecimal(
              div(recentTotal, toDecimal(String(recent.length))),
              MONEY_PLACES,
            ),
      monthsWithContribution: recent.filter(
        (month) => toDecimal(month.amount) > ZERO,
      ).length,
    },
    currentMonth: formatDecimal(
      byMonth.get(currentMonth) ?? ZERO,
      MONEY_PLACES,
    ),
    approximatedTrades,
    unconvertedTrades,
    approximatedCash,
    unconvertedCash,
    currentMonthKey: currentMonth,
    adjustments,
    incompleteMonths: [...incomplete].sort(),
    estimatedMonths: [...estimated].sort(),
    currentMonthIncomplete: incomplete.has(currentMonth),
    currentMonthEstimated: estimated.has(currentMonth),
  };
}

// --- Projection ------------------------------------------------------------

/**
 * Portfolio value the goal asks for. An income goal is the value whose
 * yearly withdrawal at `withdrawalRate` pays twelve months of it.
 */
export function goalTargetValue(
  kind: GoalTargetKind,
  amount: string,
  withdrawalRate: string,
): string {
  if (kind === "value") {
    return formatDecimal(toDecimal(amount), MONEY_PLACES);
  }

  return formatDecimal(
    div(mul(toDecimal(amount), TWELVE), toDecimal(withdrawalRate)),
    MONEY_PLACES,
  );
}

/** Round the twelfth root of yearly growth once, at ledger precision. */
export function monthlyRate(yearly: string): Decimal {
  const annual = toDecimal(yearly);
  if (annual < -ONE)
    throw new RangeError("Annual returns cannot be below -100%");

  // Compare midpoint powers as integers. Multiplying by 2^12 keeps the
  // half-unit used for rounding exact even for very small annual returns.
  const scaledGrowth = (ONE + annual) * ONE ** 11n * 2n ** 12n;
  let low = annual < ZERO ? ONE + annual : ONE;
  let high = annual < ZERO ? ONE : ONE + annual;
  while (low < high) {
    const middle = (low + high) / 2n;
    if ((2n * middle + 1n) ** 12n <= scaledGrowth) low = middle + 1n;
    else high = middle;
  }
  return low - ONE;
}

export type GoalProjectionPoint = {
  /** `YYYY-MM`. */
  month: string;
  value: string;
};

export type GoalScenarioProjection = {
  scenario: GoalScenario;
  /** Real yearly return assumed. */
  annualReturn: string;
  /** Months to the first crossing, `0` if the balance already reaches the goal. */
  monthsToTarget: number | null;
  /** `YYYY-MM` the goal is reached, `null` past the longest projection. */
  reachMonth: string | null;
  /** Value at the target month with the planned contribution. */
  valueAtTargetMonth: string | null;
  /** Least whole-cent payment that funds the goal by the deadline, after any pause. */
  requiredMonthlyContribution: string | null;
  /** Whether the balance covers the goal at the deadline, even after an earlier crossing. */
  onTrack: boolean | null;
  /** Yearly points from now to the horizon. */
  points: GoalProjectionPoint[];
};

export type GoalProjection = {
  targetValue: string;
  /** Initial monthly withdrawal at the target balance. */
  targetMonthlyWithdrawal: string;
  /** Initial monthly withdrawal at the current balance, not earned income. */
  currentMonthlyWithdrawal: string;
  /** Current value over the target value, not capped at 1. */
  progress: string;
  /** Months from now until the target month, `null` without one. */
  monthsToTargetMonth: number | null;
  horizonMonths: number;
  scenarios: GoalScenarioProjection[];
};

export type GoalProjectionInput = {
  /** Every amount below is in the same currency. */
  currentValue: string;
  monthlyContribution: string;
  targetValue: string;
  withdrawalRate: string;
  scenarios: readonly { scenario: GoalScenario; annualReturn: string }[];
  /** `YYYY-MM`, optional. */
  targetMonth: string | null;
  /** Number of initial months with no contributions, for a what-if run. */
  pauseMonths?: number;
  /** `YYYY-MM` the projection starts from. */
  currentMonth: string;
};

type Simulation = {
  /** Value at the end of each month `0..months`. */
  values: Decimal[];
  monthsToTarget: number | null;
};

/**
 * Month by month: the value grows at the monthly rate, then the month's
 * contribution lands at its end. Decimal all the way, so the projection is
 * exactly reproducible.
 */
function simulate(
  start: Decimal,
  contribution: Decimal,
  rate: Decimal,
  target: Decimal,
  months: number,
  pauseMonths: number,
): Simulation {
  const growth = add(ONE, rate);
  const values: Decimal[] = [start];
  let monthsToTarget: number | null = start >= target ? 0 : null;
  let value = start;

  for (let month = 1; month <= months; month += 1) {
    value = add(mul(value, growth), month <= pauseMonths ? ZERO : contribution);
    values.push(value);

    if (monthsToTarget === null && value >= target) {
      monthsToTarget = month;
    }
  }

  return { values, monthsToTarget };
}

/**
 * Solve the ordinary annuity in ledger units with the very same monthly
 * rate as the chart. Keep both powers exact until the final division.
 * Rounding each month's growth is equivalent to adding at most half a
 * ledger unit to each payment. This bounds the first possible cent from
 * below. Replay it once. One more cent exceeds the entire rounding interval.
 */
function requiredContribution(
  start: Decimal,
  target: Decimal,
  rate: Decimal,
  months: number,
): string | null {
  if (months === 0) return start >= target ? "0.00" : null;
  if (rate >= ZERO && start >= target) return "0.00";

  const growth = add(ONE, rate);
  const n = BigInt(months);
  if (rate === ZERO) {
    const divisor = n * CENT;
    return formatDecimal(
      ((target - start + divisor - 1n) / divisor) * CENT,
      MONEY_PLACES,
    );
  }
  const numerator = growth ** n;
  const denominator = ONE ** n;
  // Payment before rounding = (target - start * g^n) * (g - 1) / (g^n - 1).
  // With negative growth both rate and power difference change sign.
  // Keep the divisor positive for the lower bound and its ceiling in cents.
  const gap =
    (target * denominator - start * numerator) * (rate < ZERO ? -rate : rate);
  const factor =
    (rate < ZERO ? denominator - numerator : numerator - denominator) * ONE;
  const lower = gap - factor / 2n;
  const step = CENT * factor;
  const payment = lower <= ZERO ? ZERO : ((lower + step - 1n) / step) * CENT;
  let balance = start;
  for (let month = 0; month < months; month += 1) {
    balance = add(mul(balance, growth), payment);
  }
  return formatDecimal(
    balance >= target ? payment : payment + CENT,
    MONEY_PLACES,
  );
}

/**
 * Where the planned contributions take the portfolio under each real-return
 * scenario, when each reaches the goal, and what it would take to reach it
 * by the target month. Every amount is in today's money because the returns
 * are real.
 */
export function projectGoal(input: GoalProjectionInput): GoalProjection {
  const current = toDecimal(input.currentValue);
  const contribution = toDecimal(input.monthlyContribution);
  const target = toDecimal(input.targetValue);
  const withdrawal = toDecimal(input.withdrawalRate);
  const pause = input.pauseMonths ?? 0;
  if (!Number.isInteger(pause) || pause < 0 || pause > MAX_MONTHS) {
    throw new RangeError("Invalid contribution pause");
  }
  if (target <= ZERO) throw new RangeError("Expected a positive goal");
  const toTargetMonth =
    input.targetMonth === null
      ? null
      : monthsBetween(input.currentMonth, input.targetMonth);

  const simulations = input.scenarios.map((scenario) => {
    const rate = monthlyRate(scenario.annualReturn);

    return {
      scenario,
      rate,
      run: simulate(current, contribution, rate, target, MAX_MONTHS, pause),
    };
  });

  const base =
    simulations.find((entry) => entry.scenario.scenario === "base") ??
    simulations[0];
  const reach = base?.run.monthsToTarget ?? null;
  const wanted = Math.max(
    MIN_HORIZON_MONTHS,
    reach === null ? UNREACHED_HORIZON_MONTHS : reach,
    toTargetMonth ?? 0,
  );
  // Whole years plus one, so the crossing is visible before the chart ends.
  const horizonMonths = Math.min(
    MAX_MONTHS,
    (Math.ceil(wanted / MONTHS_PER_YEAR) + 1) * MONTHS_PER_YEAR,
  );

  const scenarios = simulations.map(
    ({ scenario, rate, run }): GoalScenarioProjection => {
      const points: GoalProjectionPoint[] = [];

      for (let month = 0; month <= horizonMonths; month += MONTHS_PER_YEAR) {
        points.push({
          month: addMonths(input.currentMonth, month),
          value: formatDecimal(run.values[month], MONEY_PLACES),
        });
      }

      const datedTarget =
        toTargetMonth !== null &&
        toTargetMonth > 0 &&
        toTargetMonth <= MAX_MONTHS;

      return {
        scenario: scenario.scenario,
        annualReturn: formatDecimal(
          toDecimal(scenario.annualReturn),
          RATE_PLACES,
        ),
        monthsToTarget: run.monthsToTarget,
        reachMonth:
          run.monthsToTarget === null
            ? null
            : addMonths(input.currentMonth, run.monthsToTarget),
        valueAtTargetMonth: datedTarget
          ? formatDecimal(run.values[toTargetMonth], MONEY_PLACES)
          : null,
        requiredMonthlyContribution: datedTarget
          ? requiredContribution(
              run.values[Math.min(pause, toTargetMonth)],
              target,
              rate,
              Math.max(0, toTargetMonth - pause),
            )
          : null,
        onTrack:
          toTargetMonth === null || toTargetMonth > MAX_MONTHS
            ? null
            : run.values[Math.max(0, toTargetMonth)] >= target,
        points,
      };
    },
  );

  return {
    targetValue: formatDecimal(target, MONEY_PLACES),
    targetMonthlyWithdrawal: formatDecimal(
      div(mul(target, withdrawal), TWELVE),
      MONEY_PLACES,
    ),
    currentMonthlyWithdrawal: formatDecimal(
      div(mul(current, withdrawal), TWELVE),
      MONEY_PLACES,
    ),
    progress: formatDecimal(div(current, target), RATE_PLACES),
    monthsToTargetMonth: toTargetMonth,
    horizonMonths,
    scenarios,
  };
}
