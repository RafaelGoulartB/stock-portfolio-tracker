import type { AllocationRow } from "@portifolio-tracker/shared";
import type { ReviewCycle } from "../../../../api/src/domain/review-cycle";

/** A held company with its place in the quarterly review cycle. */
export type ReviewItem = { row: AllocationRow; cycle: ReviewCycle };
