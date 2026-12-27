import type { AllocationRow, NextResult } from "@portifolio-tracker/shared";
import type { AllocationColumn, AllocationSort } from "./columns";

export function sortableValue(
  row: AllocationRow,
  id: AllocationColumn,
  nextResults: ReadonlyMap<string, NextResult> = new Map(),
): string | number | null {
  switch (id) {
    case "ticker":
      return row.ticker;
    case "targetWeight":
      return row.targetWeight === null ? null : Number(row.targetWeight);
    case "currentWeight":
      return row.plan.weight === null ? null : Number(row.plan.weight);
    case "gapWeight":
      return row.plan.gap === null ? null : Number(row.plan.gap);
    case "fill":
      return row.plan.fill === null ? null : Number(row.plan.fill);
    case "nextResult":
      return nextResults.get(row.ticker.toUpperCase())?.date ?? null;
    case "averageGrade":
      return row.averageGrade === null ? null : Number(row.averageGrade);
    case "discount":
      return row.discount === null ? null : Number(row.discount);
    case "lastContributionAt":
      return row.lastContributionAt;
    case "quantity":
      return Number(row.quantity);
    case "marketValue":
      return row.marketValue === null ? null : Number(row.marketValue);
  }
}

/** Rows with no value for the sorted column always sink to the bottom. */
export function compareRows(
  a: AllocationRow,
  b: AllocationRow,
  sort: AllocationSort,
  nextResults: ReadonlyMap<string, NextResult> = new Map(),
): number {
  // New money on hold trails the assets it can go to.
  if (sort.id === "fill") {
    const onHold =
      Number(a.plan.pause !== null) - Number(b.plan.pause !== null);

    if (onHold !== 0) {
      return onHold;
    }
  }

  const left = sortableValue(a, sort.id, nextResults);
  const right = sortableValue(b, sort.id, nextResults);

  if (left === null || right === null) {
    if (left === right) {
      return a.ticker.localeCompare(b.ticker);
    }

    return left === null ? 1 : -1;
  }

  const result =
    typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left).localeCompare(String(right));

  return (
    (sort.direction === "asc" ? result : -result) ||
    a.ticker.localeCompare(b.ticker)
  );
}
