import { describe, expect, it } from "vitest";
import {
  contributionPause,
  type PauseInput,
  yearChange,
} from "./contribution-pause";

const pause = (overrides: Partial<PauseInput>) =>
  contributionPause({
    marketPrice: "10",
    yearAgoPrice: "10",
    reviews: [],
    fairValue: null,
    fairValuePeriod: null,
    today: "2026-12-24",
    ...overrides,
  });

describe("contributionPause", () => {
  it("lets an asset without any bad news through", () => {
    expect(pause({})).toBeNull();
  });

  it("pauses at half the price of a year ago, not before", () => {
    expect(pause({ yearAgoPrice: "20" })).toEqual({
      reason: "deep-fall",
      change: "-0.50000000",
    });
    expect(pause({ yearAgoPrice: "19.60" })).toBeNull();
  });

  it("treats unknown prices as unknown, never as a fall", () => {
    expect(pause({ yearAgoPrice: null })).toBeNull();
    expect(pause({ marketPrice: null })).toBeNull();
    expect(yearChange("10", "0")).toBeNull();
  });

  it("follows only the newest grade, and only while it is recent", () => {
    const low = { period: "2026Q3", grade: "4.9" };

    expect(pause({ reviews: [{ period: "2026Q1", grade: "9" }, low] })).toEqual(
      { reason: "low-grade", grade: "4.9", period: "2026Q3" },
    );
    expect(
      pause({
        reviews: [
          { period: "2026Q2", grade: "3" },
          { period: "2026Q3", grade: "7" },
        ],
      }),
    ).toBeNull();
    expect(pause({ reviews: [{ period: "2025Q2", grade: "3" }] })).toBeNull();
    // An ungraded newer quarter does not hide the last grade given.
    expect(
      pause({ reviews: [low, { period: "2026Q4", grade: null }] }),
    ).not.toBeNull();
  });

  it("pauses 25% above a recent fair value", () => {
    const fair = { fairValue: "8", fairValuePeriod: "2026Q2" };

    expect(pause({ ...fair })).toEqual({
      reason: "above-fair-value",
      premium: "0.25000000",
    });
    expect(pause({ ...fair, marketPrice: "9.99" })).toBeNull();
    expect(pause({ ...fair, fairValuePeriod: "2025Q4" })).toBeNull();
  });
});
