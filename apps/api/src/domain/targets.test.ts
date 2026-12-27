import { describe, expect, it } from "vitest";
import { formatDecimal } from "../lib/decimal";
import { scaleTargets, sumWeights } from "./targets";

const targets = (...weights: string[]) =>
  weights.map((targetWeight, index) => ({ ticker: `T${index}`, targetWeight }));
const total = (list: { targetWeight: string }[]) =>
  formatDecimal(sumWeights(list.map((item) => item.targetWeight)), 8);

describe("scaleTargets", () => {
  it("keeps proportions when the plan grows", () => {
    expect(scaleTargets(targets("0.4", "0.2", "0.2"), "0.9")).toEqual([
      { ticker: "T0", targetWeight: "0.45000000" },
      { ticker: "T1", targetWeight: "0.22500000" },
      { ticker: "T2", targetWeight: "0.22500000" },
    ]);
  });

  it("adds up exactly even when thirds cannot", () => {
    const scaled = scaleTargets(targets("0.2", "0.2", "0.2"), "1");

    expect(total(scaled)).toBe("1.00000000");
    expect(scaled.map((item) => item.targetWeight)).toEqual([
      "0.33340000",
      "0.33330000",
      "0.33330000",
    ]);
  });

  it("stays exact for a realistic plan of 33 uneven targets", () => {
    const plan = targets(
      ...Array.from({ length: 33 }, (_, index) => `0.0${100 + index * 7}`),
    );

    for (const wanted of ["0.95", "0.9", "0.8333"]) {
      expect(total(scaleTargets(plan, wanted))).toBe(
        `${wanted.padEnd(10, "0")}`,
      );
    }
  });

  it("never revives a zero target", () => {
    expect(scaleTargets(targets("0", "0.3", "0.3"), "0.9999")[0]).toEqual({
      ticker: "T0",
      targetWeight: "0.00000000",
    });
  });

  it("leaves an empty plan alone", () => {
    expect(scaleTargets(targets("0", "0"), "0.9")).toEqual(targets("0", "0"));
  });
});
