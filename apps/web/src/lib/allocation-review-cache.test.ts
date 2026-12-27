import type { AssetReview } from "@portifolio-tracker/shared";
import { describe, expect, it } from "vitest";
import type { RouterOutputs } from "@/lib/api";
import {
  removeReviewFromList,
  upsertReviewInList,
} from "./allocation-review-cache";

type AllocationListData = RouterOutputs["allocation"]["list"];

function review(period: string, grade: string | null): AssetReview {
  return {
    period,
    grade,
    notes: null,
    fairValue: null,
    fairValueRef: null,
    watchNext: false,
  };
}

function makeData(reviews: AssetReview[]): AllocationListData {
  return {
    rows: [{ ticker: "PETR4", reviews }],
  } as unknown as AllocationListData;
}

describe("upsertReviewInList", () => {
  it("replaces an existing quarter and keeps chronological order", () => {
    const data = makeData([review("2026Q1", "8")]);
    const updated = upsertReviewInList(data, "PETR4", review("2026Q1", "9"));
    const inserted = upsertReviewInList(
      updated,
      "PETR4",
      review("2025Q4", "7"),
    );

    const periods = inserted?.rows[0]?.reviews.map((r) => r.period);
    expect(periods).toEqual(["2025Q4", "2026Q1"]);
    expect(
      inserted?.rows[0]?.reviews.find((review) => review.period === "2026Q1")
        ?.grade,
    ).toBe("9");
  });

  it("returns the data unchanged when it is undefined", () => {
    expect(
      upsertReviewInList(undefined, "PETR4", review("2026Q1", "8")),
    ).toBeUndefined();
  });
});

describe("removeReviewFromList", () => {
  it("drops one quarter and leaves the rest", () => {
    const data = makeData([review("2026Q1", "8"), review("2026Q2", "7")]);
    const result = removeReviewFromList(data, "PETR4", "2026Q1");

    expect(result?.rows[0]?.reviews.map((r) => r.period)).toEqual(["2026Q2"]);
  });
});

it("keeps confirmed updates on other rows and periods when another review is cleared", () => {
  const book = makeData([review("2026Q1", "7")]);
  const other = makeData([review("2026Q3", "6")]);
  const data = {
    ...book,
    rows: [...book.rows, ...other.rows.map((row) => ({ ...row, ticker: "B" }))],
  };
  const updated = upsertReviewInList(data, "B", review("2026Q3", "9"));
  const cleared = removeReviewFromList(updated, "PETR4", "2026Q1");
  expect(cleared?.rows[0]?.reviews).toEqual([]);
  expect(cleared?.rows[1]?.reviews).toEqual([review("2026Q3", "9")]);
});
