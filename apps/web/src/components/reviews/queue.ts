import {
  type AllocationRow,
  CASH_TICKER,
  type NextResult,
} from "@portifolio-tracker/shared";
import { quarterWindow, toQuarter } from "@/lib/quarters";
import {
  lastCompletedQuarter,
  type ReviewCycle,
  reviewCycle,
} from "../../../../api/src/domain/review-cycle";

export type ReviewScope = "held" | "watch" | "all";
export type ReviewSort = "date" | "weight" | "ticker";
export type ReviewItem = { row: AllocationRow; cycle: ReviewCycle };

export function matchesScope(row: AllocationRow, scope: ReviewScope) {
  if (row.ticker === CASH_TICKER || row.assetClass === "cash") return false;
  return scope === "all" || row.hasPosition === (scope === "held");
}

/** The calendar includes graded companies. Only pending ones take part in Next. */
export function buildReviewQueue(
  rows: readonly AllocationRow[],
  results: readonly NextResult[],
  today: string,
  scope: ReviewScope,
  sort: ReviewSort,
) {
  // A cached calendar can still contain yesterday's releases after midnight.
  const byTicker = new Map(
    results
      .filter((result) => result.date >= today)
      .map((result) => [result.ticker, result]),
  );
  const scheduled: ReviewItem[] = [];
  const unscheduled: AllocationRow[] = [];

  for (const row of rows) {
    if (!matchesScope(row, scope)) continue;
    const cycle = reviewCycle(row, byTicker.get(row.ticker), today);
    if (cycle.status === "unscheduled") unscheduled.push(row);
    else scheduled.push({ row, cycle });
  }

  scheduled.sort((a, b) => {
    if (sort === "date") {
      const byDate = (a.cycle.nextResultDate ?? "").localeCompare(
        b.cycle.nextResultDate ?? "",
      );
      if (byDate) return byDate;
    }
    if (sort === "weight") {
      const byWeight =
        Number(b.row.currentWeight) - Number(a.row.currentWeight);
      if (byWeight) return byWeight;
    }
    return a.row.ticker.localeCompare(b.row.ticker);
  });
  unscheduled.sort((a, b) => a.ticker.localeCompare(b.ticker));

  return {
    scheduled,
    due: scheduled.filter((item) => item.cycle.status === "due"),
    unscheduled,
  };
}
/** A manual review never adds a release or an obligation to the calendar. */
export function selectReview(
  queue: ReturnType<typeof buildReviewQueue>,
  today: string,
  ticker?: string,
  requestedPeriod?: string,
) {
  const manual = queue.unscheduled.find((row) => row.ticker === ticker);
  const item = manual
    ? { row: manual, cycle: reviewCycle(manual, undefined, today) }
    : (queue.scheduled.find((item) => item.row.ticker === ticker) ??
      queue.due[0]);
  if (!item) return null;

  const last = lastCompletedQuarter(today);
  const periods = Array.from(
    new Set([
      ...quarterWindow(toQuarter(last), 12).map((quarter) => quarter.key),
      ...item.row.reviews
        .filter((review) => review.period <= last)
        .map((review) => review.period),
    ]),
  )
    .sort()
    .reverse();
  const period =
    requestedPeriod &&
    item.row.ticker === ticker &&
    periods.includes(requestedPeriod)
      ? requestedPeriod
      : (item.cycle.period ?? last);
  return { ...item, period, periods };
}
