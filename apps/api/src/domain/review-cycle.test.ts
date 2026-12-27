import type { AssetReview } from "@portifolio-tracker/shared";
import { describe, expect, it } from "vitest";
import {
  lastCompletedQuarter,
  latestPublishedQuarter,
  reviewCycle,
} from "./review-cycle";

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

describe("lastCompletedQuarter", () => {
  it.each([
    ["2026-12-31", "2026Q3"],
    ["2027-01-01", "2026Q4"],
    ["2026-04-01", "2026Q1"],
    ["2026-03-31", "2025Q4"],
  ])("on %s the last closed quarter is %s", (day, quarter) => {
    expect(lastCompletedQuarter(day)).toBe(quarter);
  });
});

describe("latestPublishedQuarter", () => {
  it("counts one quarter less while the release is still ahead", () => {
    // February's release covers Q4, so on Christmas Eve Q3 is public.
    expect(latestPublishedQuarter("2027-02-01", "2026-12-24")).toBe("2026Q3");
  });

  it("does not ask for a quarter that closed but was not released yet", () => {
    // Q3 closed in September; its release is on 12 November.
    expect(latestPublishedQuarter("2026-11-12", "2026-10-20")).toBe("2026Q2");
  });

  it("does not treat a distant calendar entry as evidence of future reports", () => {
    expect(latestPublishedQuarter("2027-11-12", "2026-10-20")).toBe("2026Q3");
  });

  it("counts the quarter from its release day on", () => {
    expect(latestPublishedQuarter("2026-11-12", "2026-11-12")).toBe("2026Q3");
  });
});

describe("reviewCycle", () => {
  const next = { date: "2027-02-01", estimated: false };
  const today = "2026-12-24";

  it("is due when the published quarter has no grade", () => {
    expect(
      reviewCycle(
        { ticker: "ITUB3", reviews: [review("2026Q2", "9")] },
        next,
        today,
      ),
    ).toMatchObject({ status: "due", period: "2026Q3" });
  });

  it("stays due when the quarter has notes or a fair value but no grade", () => {
    expect(
      reviewCycle(
        { ticker: "ITUB3", reviews: [review("2026Q3", null)] },
        next,
        today,
      ).status,
    ).toBe("due");
  });

  it("is done once graded", () => {
    expect(
      reviewCycle(
        { ticker: "ITUB3", reviews: [review("2026Q3", "0")] },
        next,
        today,
      ).status,
    ).toBe("done");
  });

  it("asks nothing for an asset without scheduled results", () => {
    expect(
      reviewCycle({ ticker: "VOO", reviews: [] }, undefined, today),
    ).toMatchObject({ status: "unscheduled", period: null });
  });
});
