import {
  type AllocationRow,
  CASH_TICKER,
  type NextResult,
} from "@portifolio-tracker/shared";
import {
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
