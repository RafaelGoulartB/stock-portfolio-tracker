import {
  type AllocationRow,
  CASH_TICKER,
  type NextResult,
  type NextStep,
} from "@portifolio-tracker/shared";
import { add, formatDecimal, toDecimal, ZERO } from "../lib/decimal";
import { reviewCycle } from "./review-cycle";

const WEIGHT_PLACES = 8;

export type NextStepsInput = {
  rows: readonly AllocationRow[];
  /**
   * Scheduled results. `null` while they are loading or after they failed:
   * no review is asked for on a calendar nobody has read.
   */
  nextResults: readonly NextResult[] | null;
  /** Savings have a dedicated monthly action. Only ask to set a missing goal. */
  hasGoal: boolean | null;
  /** `YYYY-MM-DD`. */
  today: string;
};

function byDecimalDesc(a: string, b: string): number {
  const left = toDecimal(a);
  const right = toDecimal(b);

  return left === right ? 0 : left > right ? -1 : 1;
}

/**
 * What deserves the investor's attention now, most important first: data the
 * totals depend on, then risk, then the quarterly work that keeps grades and
 * fair values worth trusting. The monthly plan has its own card.
 *
 * It never says "buy" or "sell"; every step points at the screen where the
 * decision is made with its full context.
 */
export function nextSteps(input: NextStepsInput): NextStep[] {
  const steps: NextStep[] = [];
  const held = input.rows.filter(
    (row) => row.hasPosition && row.ticker !== CASH_TICKER,
  );

  const unquoted = held.filter((row) => row.marketValue === null);
  if (unquoted.length > 0) {
    steps.push({
      kind: "missing-quotes",
      tickers: unquoted.map((row) => row.ticker).sort(),
    });
  }

  // Partial totals can falsely flag a holding as too large.
  const oversized = unquoted.length
    ? []
    : held
        .flatMap((row) =>
          row.plan.status === "oversized" && row.plan.fill !== null
            ? [{ ticker: row.ticker, fill: row.plan.fill }]
            : [],
        )
        .sort((a, b) => byDecimalDesc(a.fill, b.fill));
  if (oversized.length > 0) {
    steps.push({ kind: "oversized", items: oversized });
  }

  if (input.hasGoal === false) steps.push({ kind: "set-goal" });

  if (input.nextResults) {
    const resultByTicker = new Map(
      input.nextResults.map((result) => [result.ticker, result]),
    );
    const due = held
      .map((row) => ({
        row,
        cycle: reviewCycle(row, resultByTicker.get(row.ticker), input.today),
      }))
      .filter(({ cycle }) => cycle.status === "due")
      .sort((a, b) => byDecimalDesc(a.row.currentWeight, b.row.currentWeight));

    if (due.length > 0) {
      steps.push({
        kind: "grade-results",
        items: due.flatMap(({ row, cycle }) =>
          cycle.period === null
            ? []
            : [{ ticker: row.ticker, period: cycle.period }],
        ),
        weight: unquoted.length
          ? null
          : formatDecimal(
              due.reduce(
                (sum, { row }) => add(sum, toDecimal(row.currentWeight)),
                ZERO,
              ),
              WEIGHT_PLACES,
            ),
      });
    }
  }

  // Money has been put on hold here until someone reads the case again.
  const paused = input.rows
    .flatMap((row) =>
      row.plan.pause?.reason === "deep-fall" && row.plan.status === "below"
        ? [{ ticker: row.ticker, change: row.plan.pause.change }]
        : [],
    )
    .sort((a, b) => byDecimalDesc(b.change, a.change));
  if (paused.length > 0) {
    steps.push({ kind: "check-thesis", items: paused });
  }

  // A watch-only idea with an old valuation can wait; money at stake or a
  // target that contributions chase cannot.
  const stale = input.rows
    .flatMap((row) =>
      row.plan.reviewSuggested &&
      row.plan.priceSinceFairValue !== null &&
      (row.hasPosition || row.targetWeight !== null)
        ? [{ ticker: row.ticker, change: row.plan.priceSinceFairValue }]
        : [],
    )
    .sort((a, b) =>
      byDecimalDesc(a.change.replace("-", ""), b.change.replace("-", "")),
    );
  if (stale.length > 0) {
    steps.push({ kind: "revalue", items: stale });
  }

  return steps;
}
