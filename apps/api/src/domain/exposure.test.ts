import { type AllocationRow, CASH_TICKER } from "@portifolio-tracker/shared";
import { describe, expect, it } from "vitest";
import { groupExposure } from "./exposure";

const row = (
  ticker: string,
  weight: string | null,
  target: string | null,
  hasPosition = true,
) => ({ ticker, hasPosition, plan: { weight, target } }) as AllocationRow;

const group = (rows: AllocationRow[]) =>
  groupExposure(rows, (entry) => (entry.ticker.endsWith("3") ? "br" : "us"));

describe("groupExposure", () => {
  it("sums current and target weights with decimal precision", () => {
    expect(
      group([
        row("AAA3", "0.10000001", "0.1"),
        row("BBB3", "0.20000002", "0.2"),
        row("MU", "0.7", "0.7"),
      ]),
    ).toEqual([
      {
        key: "us",
        current: "0.70000000",
        target: "0.70000000",
        gap: "0.00000000",
        held: 1,
      },
      {
        key: "br",
        current: "0.30000003",
        target: "0.30000000",
        gap: "-0.00000003",
        held: 2,
      },
    ]);
  });

  it("shows cash against its target like any other group", () => {
    const rows = [row("MU", "0.9", "0.8"), row(CASH_TICKER, "0.1", "0.2")];

    expect(groupExposure(rows, (entry) => entry.ticker)[1]).toEqual({
      key: CASH_TICKER,
      current: "0.10000000",
      target: "0.20000000",
      gap: "0.10000000",
      held: 1,
    });
  });

  it("counts an unpriced holding without inventing a weight for it", () => {
    expect(group([row("AAA3", null, "0.4"), row("BBB3", "1", "0.6")])).toEqual([
      {
        key: "br",
        current: "1.00000000",
        target: "1.00000000",
        gap: "0.00000000",
        held: 2,
      },
    ]);
  });

  it("keeps a held group without targets and drops an empty one", () => {
    expect(
      group([row("AAA3", "0.1", null), row("MU", "0", null, false)]),
    ).toEqual([
      {
        key: "br",
        current: "0.10000000",
        target: "0.00000000",
        gap: "-0.10000000",
        held: 1,
      },
    ]);
  });
});
