import type { AllocationFilterState } from "@/components/allocation/allocation-filters";

type StatusRow = { targetWeight: string | null; hasPosition: boolean };

/**
 * An asset is in the plan once it has a target, even with no position yet. A
 * holding without a target belongs there too: money in it must never drop out
 * of the default view just because nobody sized it.
 */
export function isInPlan(row: StatusRow): boolean {
  return row.targetWeight !== null || row.hasPosition;
}

export function matchesStatus(
  filters: AllocationFilterState,
  row: StatusRow,
): boolean {
  if (filters.status === "invested") {
    return isInPlan(row);
  }

  if (filters.status === "radar") {
    return !isInPlan(row);
  }

  return true;
}
