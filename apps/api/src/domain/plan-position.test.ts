import { describe, expect, it } from "vitest";
import { planContribution } from "./contribution";
import { type PlanPositionInput, planPositions } from "./plan-position";

const input = (
  targetWeight: string | null,
  marketValue: string | null,
  overrides: Partial<PlanPositionInput> = {},
): PlanPositionInput => ({
  targetWeight,
  marketValue,
  pause: null,
  yearChange: null,
  marketPrice: "10",
  referencePrice: null,
  ...overrides,
});

describe("planPositions", () => {
  it("reads targets as proportions of their sum", () => {
    const [a, b] = planPositions([input("0.6", "500"), input("0.2", "500")]);

    expect(a).toMatchObject({
      weight: "0.50000000",
      target: "0.75000000",
      fill: "0.66666667",
      gap: "0.25000000",
      status: "below",
    });
    expect(b).toMatchObject({ target: "0.25000000", fill: "2.00000000" });
  });

  it.each([
    ["94", "below"],
    ["95", "on-plan"],
    ["105", "on-plan"],
    ["106", "above"],
    ["200", "above"],
    ["201", "oversized"],
  ])("calls %s%% of the target %s", (percent, status) => {
    // The rest of a 10,000 book sits in an asset that wants all of it.
    const held = Number(percent);
    const [asset] = planPositions([
      input("0.01", String(held)),
      input("0.99", String(10_000 - held)),
    ]);

    expect(asset?.status).toBe(status);
  });

  it("keeps targets but suspends comparisons across the book if a holding is unpriced", () => {
    const [unpriced, priced, empty, idea] = planPositions([
      input("0.5", null),
      input("0.2", "500"),
      input("0.3", "0"),
      input(null, "100"),
    ]);
    const unknown = { status: "no-price", weight: null, fill: null, gap: null };
    expect(unpriced).toMatchObject({ ...unknown, target: "0.50000000" });
    expect(priced).toMatchObject({ ...unknown, target: "0.20000000" });
    expect(empty).toMatchObject({ ...unknown, target: "0.30000000" });
    expect(idea).toMatchObject({
      status: "no-target",
      weight: null,
      gap: null,
    });
  });

  it("distinguishes a watch-only idea with zero units from a holding without a price", () => {
    const [empty, held] = planPositions([
      input("0.5", "0"),
      input("0.5", "100"),
    ]);
    expect(empty).toMatchObject({ status: "below", fill: "0.00000000" });
    expect(held).toMatchObject({ weight: "1.00000000", fill: "2.00000000" });
    expect(
      planPositions([input(null, null), input("1", "100")])[1]?.weight,
    ).toBeNull();
  });

  it("reads the same fill the contribution plan starts from", () => {
    const book: [string, string | null][] = [
      ["0.3", "100"],
      ["0.5", "400"],
      ["0.24", "1000"],
    ];
    const orders = planContribution({
      assets: book.map(([targetWeight, marketValue], index) => ({
        ticker: String(index),
        assetClass: "stock_br",
        spotPrice: null,
        currency: "BRL",
        targetWeight,
        marketValue,
        executionPrice: "1",
        executionFxApplied: false,
        unitPlaces: 4,
        byValue: false,
        paused: false,
      })),
      amount: "1000",
      maxOrders: 5,
      minOrder: "0",
    }).orders;
    const positions = planPositions(book.map((row) => input(...row)));

    expect(orders).toHaveLength(2);
    for (const order of orders) {
      expect(order.fillBefore).toBe(positions[Number(order.ticker)]?.fill);
    }
  });

  it("pauses only what the plan could buy", () => {
    const pause = { reason: "deep-fall", change: "-0.6" } as const;
    const [planned, idea] = planPositions([
      input("1", "100", { pause }),
      input(null, "0", { pause }),
    ]);

    expect(planned?.pause).toEqual(pause);
    expect(idea?.pause).toBeNull();
  });

  it("asks for a new valuation after a 25% move, either way", () => {
    const suggested = (referencePrice: string) =>
      planPositions([input("1", "100", { referencePrice })])[0]
        ?.reviewSuggested;

    expect(suggested("8")).toBe(true);
    expect(suggested("8.1")).toBe(false);
    expect(suggested("14")).toBe(true);
  });
});
