import { describe, expect, it } from "vitest";
import {
  type ClosePoint,
  closeOnOrBefore,
  fairValueAsOf,
  fairValueReviews,
  referencePrice,
  type SkillObservation,
  shiftMonths,
  skillObservations,
  splitAdjustedFairValue,
  valuationSkill,
  yearAgoClose,
} from "./valuation-skill";

function monthly(start: string, closes: number[]): ClosePoint[] {
  return closes.map((close, index) => ({
    asOf: shiftMonths(start, -index),
    close: String(close),
  }));
}

describe("price helpers", () => {
  it("shifts months and clamps to the month's last day", () => {
    expect(shiftMonths("2026-03-31", 1)).toBe("2026-02-28");
    expect(shiftMonths("2026-09-27", 12)).toBe("2025-09-27");
    expect(shiftMonths("2026-06-30", -12)).toBe("2027-06-30");
  });

  it("reads the last close at or before a day", () => {
    const points = [
      { asOf: "2026-06-26", close: "10" },
      { asOf: "2026-06-29", close: "11" },
      { asOf: "2026-07-01", close: "12" },
    ];

    expect(closeOnOrBefore(points, "2026-06-30")).toBe(11);
    expect(closeOnOrBefore(points, "2026-06-01")).toBeNull();
  });

  it("reads the close a year ago only when the history reaches it", () => {
    const points = monthly("2025-09-27", [100, 105, 110]);

    expect(yearAgoClose(points, "2026-09-27")).toBe("100.00000000");
    expect(yearAgoClose(points.slice(1), "2026-09-27")).toBeNull();
  });

  it("uses the close on the day the fair value was known", () => {
    const points = [
      { asOf: "2026-06-29", close: "20" },
      { asOf: "2026-06-30", close: "21" },
      { asOf: "2026-08-14", close: "25" },
    ];

    expect(referencePrice(points, "2026-06-30")).toBe("21.00000000");
    expect(referencePrice(points, "2026-08-20")).toBe("25.00000000");
  });
});

describe("fair value anchoring", () => {
  it("anchors on the later of the quarter end and the last edit", () => {
    // Written in August, after Q2 results were out: the Q2 close is stale.
    expect(fairValueAsOf("2026Q2", "2026-08-14")).toBe("2026-08-14");
    expect(fairValueAsOf("2026Q2", "2026-06-12")).toBe("2026-06-30");
    expect(fairValueAsOf("2026Q2", null)).toBe("2026-06-30");
  });

  it("rescales a fair value by every split after it was known", () => {
    const splits = [
      {
        ticker: "AAA",
        effectiveAt: "2026-03-02",
        fromQuantity: "1",
        toQuantity: "2",
      },
      {
        ticker: "AAA",
        effectiveAt: "2025-01-02",
        fromQuantity: "1",
        toQuantity: "10",
      },
    ];

    // Only the 2:1 split came after the fair value.
    expect(splitAdjustedFairValue("40", "2025-12-31", splits)).toBe(
      "20.00000000",
    );
    expect(splitAdjustedFairValue("40", "2026-03-02", splits)).toBe(
      "40.00000000",
    );
  });

  it("builds the reviews the plan reads, per ticker", () => {
    const reviews = fairValueReviews(
      [
        {
          ticker: "AAA",
          period: "2025Q4",
          fairValue: "40",
          editedOn: "2026-01-20",
        },
        { ticker: "BBB", period: "2025Q4", fairValue: "40", editedOn: null },
        { ticker: "AAA", period: "2026Q1", fairValue: null, editedOn: null },
      ],
      [
        {
          ticker: "AAA",
          effectiveAt: "2026-03-02",
          fromQuantity: "1",
          toQuantity: "2",
        },
      ],
    );

    expect(reviews).toEqual([
      {
        ticker: "AAA",
        period: "2025Q4",
        fairValue: "20.00000000",
        asOf: "2026-01-20",
      },
      {
        ticker: "BBB",
        period: "2025Q4",
        fairValue: "40.00000000",
        asOf: "2025-12-31",
      },
    ]);
  });
});

describe("skillObservations", () => {
  const series = new Map([
    [
      "AAA",
      [
        { asOf: "2025-06-30", close: "10" },
        { asOf: "2026-06-30", close: "15" },
      ],
    ],
  ]);

  it("pairs a fair value with its 12-month outcome", () => {
    const { observations, pending } = skillObservations(
      [
        {
          ticker: "AAA",
          period: "2025Q2",
          fairValue: "20",
          asOf: "2025-06-30",
        },
      ],
      series,
      "2026-09-27",
    );

    expect(pending).toBe(0);
    expect(observations[0]?.discount).toBeCloseTo(Math.log(2), 10);
    expect(observations[0]?.outcome).toBeCloseTo(Math.log(1.5), 10);
  });

  it("counts reviews whose outcome is still in the future as pending", () => {
    const { observations, pending } = skillObservations(
      [
        {
          ticker: "AAA",
          period: "2026Q2",
          fairValue: "20",
          asOf: "2026-06-30",
        },
      ],
      series,
      "2026-09-27",
    );

    expect(observations).toEqual([]);
    expect(pending).toBe(1);
  });

  it("waits a year from the day the fair value was known", () => {
    // Quarter ended 2025-06-30 but the review was written in August.
    const { observations, pending } = skillObservations(
      [
        {
          ticker: "AAA",
          period: "2025Q2",
          fairValue: "20",
          asOf: "2025-08-15",
        },
      ],
      series,
      "2026-07-31",
    );

    expect(observations).toEqual([]);
    expect(pending).toBe(1);
  });

  it("counts due reviews without prices as missing, not as evidence", () => {
    const { observations, pending, missing } = skillObservations(
      [
        {
          ticker: "AAA",
          period: "2025Q2",
          fairValue: "20",
          asOf: "2025-06-30",
        },
        {
          ticker: "ZZZ",
          period: "2025Q2",
          fairValue: "20",
          asOf: "2025-06-30",
        },
      ],
      series,
      "2026-09-27",
    );

    expect(observations).toHaveLength(1);
    expect(pending).toBe(0);
    expect(missing).toBe(1);
  });
});

function quarter(
  period: string,
  pairs: [number, number][],
): SkillObservation[] {
  return pairs.map(([discount, outcome], index) => ({
    period,
    ticker: `T${index}`,
    discount,
    outcome,
  }));
}

describe("valuationSkill", () => {
  it("claims nothing before any review has a 12-month outcome", () => {
    expect(valuationSkill([], { pending: 28 })).toEqual({
      ic: null,
      pairs: 0,
      periods: 0,
      pending: 28,
      missing: 0,
    });
  });

  it("rewards discounts that keep ranking the next year's returns", () => {
    const observations = Array.from({ length: 40 }, (_, q) =>
      quarter(`20${10 + Math.floor(q / 4)}Q${(q % 4) + 1}`, [
        [0.3, 0.15],
        [0.1, 0.05],
        [-0.1, -0.05],
        [-0.3, -0.15],
        [0, 0],
      ]),
    ).flat();
    const skill = valuationSkill(observations, { pending: 0 });

    expect(skill.ic).toBe("1.00000000");
    expect(skill.pairs).toBe(200);
  });

  it("reports discounts that point the wrong way", () => {
    const observations = Array.from({ length: 80 }, (_, q) =>
      quarter(`${2000 + Math.floor(q / 4)}Q${(q % 4) + 1}`, [
        [0.3, -0.15],
        [0.1, -0.05],
        [-0.1, 0.05],
        [-0.3, 0.15],
      ]),
    ).flat();
    const skill = valuationSkill(observations, { pending: 0 });

    expect(skill.ic).toBe("-1.00000000");
  });

  it("ignores market-wide moves and quarters too small to rank", () => {
    const rally = quarter("2025Q2", [
      [0.3, 0.5],
      [0.1, 0.35],
      [-0.1, 0.25],
    ]);
    const tooSmall = quarter("2025Q3", [
      [0.9, -0.9],
      [-0.9, 0.9],
    ]);
    const skill = valuationSkill([...rally, ...tooSmall], { pending: 0 });

    expect(skill.periods).toBe(1);
    expect(skill.pairs).toBe(3);
    expect(Number(skill.ic)).toBeGreaterThan(0.95);
  });
});
