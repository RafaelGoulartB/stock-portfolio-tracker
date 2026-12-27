import { describe, expect, it } from "vitest";
import { formatDecimal, toDecimal } from "../lib/decimal";
import { monthlyRate } from "./goals";
import { compareWithdrawals } from "./withdrawals";

const base = {
  startingValue: "2400",
  monthlyWithdrawal: "100",
  annualReturn: "0",
  years: 2,
  drop: "0.5",
};

describe("compareWithdrawals", () => {
  it("isolates sequence risk, ends at zero exactly and never finances a shortfall", () => {
    expect(compareWithdrawals(base)).toEqual([
      {
        timing: "none",
        fundedMonths: 24,
        finalBalance: "0.00",
        monthlyLimit: "100.00",
      },
      {
        timing: "early",
        fundedMonths: 12,
        finalBalance: null,
        monthlyLimit: "50.00",
      },
      {
        timing: "late",
        fundedMonths: 18,
        finalBalance: null,
        monthlyLimit: "66.66",
      },
    ]);
  });

  it("pays partial cents only if an entire withdrawal is available", () => {
    const paths = compareWithdrawals({
      ...base,
      startingValue: "2399.99999999",
    });
    expect(paths[0]).toMatchObject({
      fundedMonths: 23,
      monthlyLimit: "99.99",
      finalBalance: null,
    });
    expect(
      compareWithdrawals({ ...base, monthlyWithdrawal: "2401" })[0]
        .fundedMonths,
    ).toBe(0);
  });

  it("has the same balance without withdrawals across matching return paths", () => {
    const [, early, late] = compareWithdrawals({
      ...base,
      monthlyWithdrawal: "0",
      years: 30,
      annualReturn: "0.04",
    });
    expect(early.finalBalance).toBe(late.finalBalance);
    expect(early.fundedMonths).toBe(360);
  });

  it("models the total loss of capital, negative real returns and no additional shock", () => {
    expect(monthlyRate("-1")).toBe(toDecimal("-1"));
    expect(monthlyRate("-0.01")).toBeLessThan(0n);
    const negative = compareWithdrawals({
      ...base,
      annualReturn: "-0.01",
      drop: "0",
    });
    for (const path of negative) {
      expect(path.fundedMonths).toBe(23);
      expect(path.monthlyLimit).toBe(negative[0].monthlyLimit);
    }
    for (const path of compareWithdrawals({ ...base, annualReturn: "-1" })) {
      expect(path.fundedMonths).toBe(0);
      expect(path.monthlyLimit).toBe("0.00");
    }
    const [, early, late] = compareWithdrawals({ ...base, drop: "1" });
    expect(early.fundedMonths).toBe(0);
    expect(late.fundedMonths).toBe(12);
  });

  it.each(["-0.025", "0.04", "0.20"])(
    "replays the upper cent at %s and rejects a cent more",
    (annualReturn) => {
      const input = {
        ...base,
        startingValue: "1800000",
        drop: "0.25",
        years: 30,
        annualReturn,
      };
      for (const [index, path] of compareWithdrawals(input).entries()) {
        const higher = formatDecimal(
          toDecimal(path.monthlyLimit) + toDecimal("0.01"),
          2,
        );
        const run = (monthlyWithdrawal: string) =>
          compareWithdrawals({ ...input, monthlyWithdrawal })[index];
        expect(run(path.monthlyLimit).fundedMonths).toBe(360);
        expect(run(higher).fundedMonths).toBeLessThan(360);
      }
    },
  );

  it("bounds both the years and the financial assumptions", () => {
    for (const change of [
      { years: 0 },
      { years: 61 },
      { years: 1.1 },
      { annualReturn: "-1.01" },
      { annualReturn: "0.21" },
      { monthlyWithdrawal: "-1" },
      { startingValue: "-1" },
      { drop: "1.01" },
      { drop: "-0.1" },
    ])
      expect(() => compareWithdrawals({ ...base, ...change })).toThrow(
        RangeError,
      );
  });
});
