import {
  type AllocationRow,
  CASH_TICKER,
  type NextResult,
  parseQuarterKey,
  quarterKey,
  type ReviewPeriod,
} from "@portifolio-tracker/shared";

/**
 * Where one asset stands in the quarterly review cycle.
 *
 * - `due` — results of {@link ReviewCycle.period} are out and ungraded.
 * - `done` — that quarter, or a later one, already has a grade.
 * - `unscheduled` — the calendar knows no results for it (funds, Treasury
 *   ETFs, companies no provider covers), so nothing is asked of the user.
 */
export type ReviewStatus = "due" | "done" | "unscheduled";

export type ReviewCycle = {
  ticker: string;
  status: ReviewStatus;
  /** Newest quarter with published results, `null` when unscheduled. */
  period: ReviewPeriod | null;
  /** Date of the next results, `YYYY-MM-DD`. */
  nextResultDate: string | null;
  nextResultEstimated: boolean;
};

/**
 * Quarters between a review period and the last completed quarter of
 * `today`. A review of the quarter that just closed is age `0`: reviews are
 * written after results, so the freshest possible one is never stale.
 */
export function quarterAge(period: ReviewPeriod, today: string): number {
  const index = (key: ReviewPeriod) => {
    const { year, quarter } = parseQuarterKey(key);
    return year * 4 + quarter;
  };

  return Math.max(0, index(lastCompletedQuarter(today)) - index(period));
}

function shiftQuarter(period: ReviewPeriod, delta: number): ReviewPeriod {
  const { year, quarter } = parseQuarterKey(period);
  const index = year * 4 + quarter - 1 + delta;

  return quarterKey(Math.floor(index / 4), (index % 4) + 1);
}

/** Last calendar quarter that was already over on `day` (`YYYY-MM-DD`). */
export function lastCompletedQuarter(day: string): ReviewPeriod {
  const [year = 1970, month = 1] = day.split("-").map(Number);

  return shiftQuarter(quarterKey(year, Math.floor((month - 1) / 3) + 1), -1);
}

/**
 * Newest quarter a company has already reported.
 *
 * Results released on a day cover the last quarter completed before it, so
 * the release still ahead covers one quarter more than what is public now.
 * The release date alone decides it: providers label fiscal periods in
 * incompatible ways, or not at all.
 */
export function latestPublishedQuarter(
  resultDate: string,
  today: string,
): ReviewPeriod {
  const covered = lastCompletedQuarter(resultDate);

  // A provider can skip releases. Never make a quarter due before it ends.
  const inferred = resultDate > today ? shiftQuarter(covered, -1) : covered;
  const lastClosed = lastCompletedQuarter(today);
  return inferred > lastClosed ? lastClosed : inferred;
}

export function reviewCycle(
  row: Pick<AllocationRow, "ticker" | "reviews">,
  nextResult: Pick<NextResult, "date" | "estimated"> | undefined,
  today: string,
): ReviewCycle {
  if (row.ticker === CASH_TICKER || !nextResult) {
    return {
      ticker: row.ticker,
      status: "unscheduled",
      period: null,
      nextResultDate: null,
      nextResultEstimated: false,
    };
  }

  const period = latestPublishedQuarter(nextResult.date, today);
  // Period keys (`2026Q1`) sort chronologically as plain strings.
  const graded = row.reviews.some(
    (review) => review.grade !== null && review.period >= period,
  );

  return {
    ticker: row.ticker,
    status: graded ? "done" : "due",
    period,
    nextResultDate: nextResult.date,
    nextResultEstimated: nextResult.estimated,
  };
}
