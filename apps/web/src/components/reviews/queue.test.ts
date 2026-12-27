import type { AllocationRow, NextResult } from "@portifolio-tracker/shared";
import { describe, expect, it } from "vitest";
import { buildReviewQueue, selectReview } from "./queue";

const today = "2026-12-26";

function asset(ticker: string, fields: Partial<AllocationRow> = {}) {
  return {
    ticker,
    assetClass: "stock_br",
    hasPosition: true,
    currentWeight: "0.05",
    reviews: [],
    ...fields,
  } as AllocationRow;
}

function release(ticker: string, date: string, estimated = false): NextResult {
  return { ticker, date, estimated, source: "yahoo", period: null };
}

describe("review queue", () => {
  it("orders the whole calendar by date, even if the first company is graded", () => {
    const rows = [
      asset("LATE3", { currentWeight: "0.45" }),
      asset("SOON3"),
      asset("DONE3", {
        reviews: [
          {
            period: "2026Q3",
            grade: "0",
            notes: null,
            fairValue: null,
            fairValueRef: null,
            watchNext: false,
          },
        ],
      }),
    ];
    const calendar = [
      release("LATE3", "2027-02-10"),
      release("SOON3", "2027-01-20", true),
      release("DONE3", today),
    ];
    const { scheduled, due } = buildReviewQueue(
      rows,
      calendar,
      today,
      "held",
      "date",
    );

    expect(scheduled.map(({ row }) => row.ticker)).toEqual([
      "DONE3",
      "SOON3",
      "LATE3",
    ]);
    expect(due.map(({ row }) => row.ticker)).toEqual(["SOON3", "LATE3"]);
    expect(due[0]?.cycle).toMatchObject({
      nextResultDate: "2027-01-20",
      nextResultEstimated: true,
      period: "2026Q3",
    });
  });

  it("uses open positions, including unpriced ones, independently of targets", () => {
    const rows = [
      asset("HELD3", { currentWeight: "0", quoteMissing: true }),
      asset("WATCH3", {
        hasPosition: false,
        currentWeight: "0",
        targetWeight: "0.12",
      }),
      asset("CASH", { assetClass: "cash" }),
    ];
    const calendar = [
      release("WATCH3", "2027-01-10"),
      release("HELD3", "2027-01-10"),
      release("CASH", today),
      release("OTHER3", today),
    ];
    const tickers = (scope: "held" | "watch" | "all") =>
      buildReviewQueue(rows, calendar, today, scope, "date").scheduled.map(
        ({ row }) => row.ticker,
      );

    expect(tickers("held")).toEqual(["HELD3"]);
    expect(tickers("watch")).toEqual(["WATCH3"]);
    expect(tickers("all")).toEqual(["HELD3", "WATCH3"]);
  });

  it("keeps missing and past dates out of the grading count in each filter", () => {
    const rows = [
      asset("FUND"),
      asset("IDEA3", { hasPosition: false }),
      asset("CASH"),
    ];
    const results = [release("IDEA3", "2026-12-25")];

    expect(buildReviewQueue(rows, results, today, "watch", "date")).toEqual({
      scheduled: [],
      due: [],
      unscheduled: [rows[1]],
    });
    expect(
      buildReviewQueue(rows, [], today, "held", "date").unscheduled,
    ).toEqual([rows[0]]);
    expect(buildReviewQueue([], [], today, "all", "date").scheduled).toEqual(
      [],
    );
  });

  it("keeps the selected order for the next pending review", () => {
    const rows = [asset("ZED3", { currentWeight: "0.26" }), asset("ABC3")];
    const calendar = [release("ABC3", today), release("ZED3", "2027-03-01")];
    const next = (sort: "weight" | "ticker") =>
      buildReviewQueue(rows, calendar, today, "all", sort).due[0]?.row.ticker;

    expect(next("weight")).toBe("ZED3");
    expect(next("ticker")).toBe("ABC3");
  });
});
describe("quarter selection", () => {
  const queue = buildReviewQueue(
    [asset("ITUB3"), asset("FUND")],
    [release("ITUB3", "2027-01-27")],
    today,
    "held",
    "date",
  );

  it("supports manual notes without inventing a release or changing the queue", () => {
    const item = selectReview(queue, today, "FUND", "2026Q2");
    expect(item).toMatchObject({
      period: "2026Q2",
      cycle: { status: "unscheduled", period: null, nextResultDate: null },
    });
    expect(queue.due.map((item) => item.row.ticker)).toEqual(["ITUB3"]);
  });

  it("keeps the inferred due period independent of the quarter being edited", () => {
    expect(selectReview(queue, today, "ITUB3", "2025Q1")).toMatchObject({
      period: "2025Q1",
      cycle: { period: "2026Q3" },
    });
    expect(selectReview(queue, today, "ITUB3", "2027Q1")?.period).toBe(
      "2026Q3",
    );
    expect(selectReview(queue, today, "UNKNOWN", "2026Q1")?.period).toBe(
      "2026Q3",
    );
    expect(selectReview(queue, today, "FUND")?.period).toBe("2026Q3");
  });
});
