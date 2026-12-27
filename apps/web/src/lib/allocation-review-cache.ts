import type { AssetReview } from "@portifolio-tracker/shared";
import type { RouterOutputs } from "@/lib/api";

type AllocationListData = RouterOutputs["allocation"]["list"];

/** Insert or replace one quarterly review on a ticker row. */
export function upsertReviewInList(
  data: AllocationListData | undefined,
  ticker: string,
  review: AssetReview,
): AllocationListData | undefined {
  if (!data) {
    return data;
  }

  return {
    ...data,
    rows: data.rows.map((row) => {
      if (row.ticker !== ticker) {
        return row;
      }

      const reviews = [
        ...row.reviews.filter((entry) => entry.period !== review.period),
        review,
      ].sort((a, b) => a.period.localeCompare(b.period));

      return { ...row, reviews };
    }),
  };
}

/** Drop one quarterly review; other tickers stay untouched. */
export function removeReviewFromList(
  data: AllocationListData | undefined,
  ticker: string,
  period: string,
): AllocationListData | undefined {
  if (!data) {
    return data;
  }

  return {
    ...data,
    rows: data.rows.map((row) => {
      if (row.ticker !== ticker) {
        return row;
      }

      return {
        ...row,
        reviews: row.reviews.filter((entry) => entry.period !== period),
      };
    }),
  };
}
