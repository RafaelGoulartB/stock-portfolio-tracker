import { describe, expect, it } from "vitest";
import {
  type ContributionAsset,
  type ContributionInput,
  type ContributionPlan,
  compareOrderCost,
  maximumCashUse,
  planContribution,
  purchaseFunding,
  reconcileCash,
  settledFunding,
} from "./contribution";

function asset(
  ticker: string,
  targetWeight: string | null,
  marketValue: string | null,
  overrides: Partial<ContributionAsset> = {},
): ContributionAsset {
  return {
    ticker,
    assetClass: ticker === "CASH" ? "cash" : "stock_us",
    spotPrice: null,
    currency: "USD",
    targetWeight,
    marketValue,
    executionPrice: "100",
    executionFxApplied: true,
    unitPlaces: 4,
    byValue: false,
    paused: false,
    ...overrides,
  };
}

function plan(
  assets: ContributionAsset[],
  overrides: Partial<ContributionInput> = {},
): ContributionPlan {
  return planContribution({
    assets,
    amount: "1000",
    maxOrders: 5,
    minOrder: "0",
    ...overrides,
  });
}

const amounts = (result: ContributionPlan) =>
  Object.fromEntries(
    result.orders.map((order) => [order.ticker, order.amount]),
  );
const cents = (value: string) => Math.round(Number(value) * 100);
const accounted = (result: ContributionPlan) =>
  result.orders.reduce((sum, order) => sum + cents(order.amount), 0) +
  cents(result.undeployed) +
  cents(result.change);

describe("planContribution: who gets the money", () => {
  it("raises the emptiest assets to one common level", () => {
    // Targets are equal, so 1,000 lifts 100 and 300 to 700 each.
    const result = plan([
      asset("A", "0.25", "100"),
      asset("B", "0.25", "300"),
      asset("C", "0.25", "900"),
    ]);

    expect(amounts(result)).toEqual({ A: "600.00", B: "400.00" });
    expect(result.skipped).toEqual([
      { ticker: "C", reason: "fuller", fill: "2.07692308" },
    ]);
  });

  it("measures emptiness against each target, not in money", () => {
    // B lacks more money, but A holds a smaller part of what it should.
    const result = plan([asset("A", "0.1", "50"), asset("B", "0.9", "9000")], {
      amount: "100",
    });

    expect(amounts(result)).toEqual({ A: "100.00" });
  });

  it("explains an above-target holding diluted by a deposit before its purchase", () => {
    const result = plan([asset("A", "0.5", "520"), asset("B", "0.5", "480")], {
      amount: "100",
    });
    // Half of the new 1,100 book is 550, leaving 30 and 70 of room.
    expect(result.orders.find((order) => order.ticker === "A")).toMatchObject({
      amount: "30.00",
      weightBefore: "0.52000000",
      weightAtDeposit: "0.47272727",
      weightAfter: "0.50000000",
      target: "0.50000000",
      fillAtDeposit: "0.94545455",
      assetRoom: "30.00",
      classRoom: "100.00",
      classSpent: "100.00",
    });
  });

  it("shows a binding class ceiling and cash above target from unspent money", () => {
    const result = plan(
      [
        asset("A", "0.5", "100"),
        asset("LEGACY", null, "440"),
        asset("OTHER", "0.4", "360", { assetClass: "etf", paused: true }),
        asset("CASH", "0.1", "100", { byValue: true }),
      ],
      { amount: "100" },
    );
    expect(result.orders.find((order) => order.ticker === "A")).toMatchObject({
      amount: "10.00",
      assetRoom: "450.00",
      classRoom: "10.00",
      classSpent: "10.00",
    });
    expect(
      result.orders.find((order) => order.ticker === "CASH"),
    ).toMatchObject({
      amount: "10.00",
      weightBefore: "0.10000000",
      weightAtDeposit: "0.09090909",
      weightAfter: "0.17272727",
      target: "0.10000000",
    });
    expect(result.cashTotal).toBe("90.00");
  });

  it("splits an empty book by target", () => {
    expect(
      amounts(
        plan([
          asset("A", "0.5", "0"),
          asset("B", "0.3", "0"),
          asset("C", "0.2", "0"),
        ]),
      ),
    ).toEqual({ A: "500.00", B: "300.00", C: "200.00" });
  });

  it("treats targets that miss 100% as proportions", () => {
    const half = plan([asset("A", "0.3", "0"), asset("B", "0.1", "0")]);
    const full = plan([asset("A", "0.75", "0"), asset("B", "0.25", "0")]);

    expect(amounts(half)).toEqual(amounts(full));
    expect(half.orders[0]?.fillAfter).toBe("1.00000000");
  });

  it("never leaves money idle once every target is reached", () => {
    const result = plan([asset("A", "0.5", "500"), asset("B", "0.5", "500")], {
      amount: "100000",
    });

    expect(amounts(result)).toEqual({ A: "50000.00", B: "50000.00" });
    expect(result.change).toBe("0.00");
  });

  it("gives nothing to an asset without a target but counts its size", () => {
    const result = plan([asset("A", "1", "1000"), asset("OLD", null, "1000")]);

    expect(amounts(result)).toEqual({ A: "1000.00" });
    // A holds half of a book it should fill alone.
    expect(result.orders[0]?.fillBefore).toBe("0.50000000");
    expect(result.distanceBefore).toBe("0.50000000");
  });
});

describe("planContribution: pauses and missing data", () => {
  it("skips a paused asset and says so", () => {
    const result = plan([
      asset("A", "0.5", "0", { paused: true }),
      asset("B", "0.5", "500"),
    ]);

    expect(amounts(result)).toEqual({ B: "250.00" });
    expect(result.undeployed).toBe("750.00");
    expect(result.skipped).toEqual([
      { ticker: "A", reason: "paused", fill: "0.00000000" },
    ]);
  });

  it("never reads a holding without a price as an empty one", () => {
    const result = plan([asset("A", "0.5", null), asset("B", "0.5", "500")]);

    expect(result.orders).toEqual([]);
    expect(result.unpriced).toEqual(["A"]);
    expect(result.distanceBefore).toBeNull();
    expect(result.skipped).toEqual([
      { ticker: "A", reason: "no-price", fill: null },
    ]);
  });

  it("keeps the cheque in cash when nothing may receive it", () => {
    const result = plan([asset("A", "1", "0", { paused: true })]);

    expect(result.orders).toEqual([]);
    expect(result.undeployed).toBe("1000.00");
  });
});

describe("planContribution: cash", () => {
  const cash = (
    target: string,
    held: string,
    overrides: Partial<ContributionAsset> = {},
  ) =>
    asset("CASH", target, held, {
      currency: "BRL",
      executionPrice: null,
      executionFxApplied: false,
      byValue: true,
      ...overrides,
    });

  it("competes for money like any other asset", () => {
    // Cash holds 50% of its target and A 60%: cash rises first, then both.
    const result = plan(
      [
        cash("0.2", "1000"),
        asset("A", "0.2", "1200"),
        asset("B", "0.6", "7800", { assetClass: "etf" }),
      ],
      { amount: "600" },
    );

    expect(amounts(result)).toEqual({ CASH: "400.00", A: "200.00" });
    expect(
      result.orders.find((order) => order.ticker === "CASH"),
    ).toMatchObject({ units: null, fillBefore: "0.50000000" });
  });

  it("takes the whole contribution while it is the emptiest", () => {
    const result = plan([cash("0.5", "100"), asset("A", "0.5", "2000")]);

    expect(amounts(result)).toEqual({ CASH: "1000.00" });
  });

  it("absorbs what does not complete a unit instead of a second cash line", () => {
    const result = plan([
      cash("0.1", "0"),
      asset("A", "0.9", "0", { executionPrice: "70", unitPlaces: 0 }),
    ]);

    // 900 buys twelve shares at 70; the other 60 join the 100 of cash.
    expect(amounts(result)).toEqual({ A: "840.00", CASH: "100.00" });
    expect(result.cashTotal).toBe("160.00");
    expect(result.change).toBe("60.00");
    expect(result.distanceAfter).toBe("0.06000000");
  });

  it("can be left out once without giving up its place in the plan", () => {
    const result = plan([
      cash("0.5", "0", { paused: true }),
      asset("A", "0.5", "500"),
    ]);

    expect(amounts(result)).toEqual({ A: "250.00" });
    expect(result.orders[0]?.fillAfter).toBe("1.00000000");
    expect(result.undeployed).toBe("750.00");
  });
});

describe("planContribution: orders worth placing", () => {
  const ten = Array.from({ length: 10 }, (_, index) =>
    asset(`T${index}`, "0.1", String(100 + index * 10)),
  );

  it("prefers a few orders over many crumbs", () => {
    const result = plan(ten, { amount: "220" });

    expect(result.orders.length).toBeLessThanOrEqual(5);
    expect(accounted(result)).toBe(22_000);
    expect(result.skipped.some((entry) => entry.reason === "order-limit")).toBe(
      true,
    );
  });

  it("opens more orders instead of overfilling when the cheque is large", () => {
    const result = plan(ten, { amount: "10000" });

    expect(result.orders).toHaveLength(10);
    for (const order of result.orders) {
      expect(Number(order.fillAfter)).toBeCloseTo(1, 4);
    }
  });

  it("drops orders below the minimum", () => {
    const result = plan(
      [
        asset("A", "0.5", "0"),
        asset("B", "0.05", "0"),
        asset("C", "0.45", "0"),
      ],
      { amount: "300", minOrder: "50" },
    );

    // B's 15.00 is a crumb, yet dropping it would overfill A and C.
    expect(accounted(result)).toBe(30_000);
    const roomy = plan(
      [
        asset("A", "0.5", "0"),
        asset("B", "0.05", "40"),
        asset("C", "0.45", "0"),
      ],
      { amount: "300", minOrder: "50" },
    );
    expect(Object.keys(amounts(roomy))).not.toContain("B");
  });
});

describe("planContribution: whole units", () => {
  const b3 = (ticker: string, target: string, held: string, price: string) =>
    asset(ticker, target, held, {
      currency: "BRL",
      executionPrice: price,
      executionFxApplied: false,
      unitPlaces: 0,
    });

  it("keeps change when a fractional order has reached its target", () => {
    const result = plan([
      b3("PETR4", "0.5", "0", "33"),
      asset("VOO", "0.5", "0"),
    ]);

    expect(result.orders).toMatchObject([
      { ticker: "VOO", amount: "500.00", units: "5.0000" },
      { ticker: "PETR4", amount: "495.00", units: "15.0000" },
    ]);
    expect(result.change).toBe("5.00");
  });

  it("buys one more unit where it is missed most, then reports change", () => {
    const result = plan([
      b3("AAA3", "0.5", "0", "70"),
      b3("BBB3", "0.5", "0", "40"),
    ]);

    // 500 each: 7 × 70 and 12 × 40 leave 30, too little for another unit.
    expect(amounts(result)).toEqual({ AAA3: "490.00", BBB3: "480.00" });
    expect(result.change).toBe("30.00");
  });

  it("does not suggest a share the cheque cannot buy", () => {
    const result = plan(
      [b3("PRICY3", "0.5", "0", "900"), b3("CHEAP3", "0.5", "50", "10")],
      { amount: "200" },
    );

    expect(amounts(result)).toEqual({ CHEAP3: "70.00" });
    expect(result.change).toBe("130.00");
  });
});

describe("planContribution: invariants on random books", () => {
  // Small deterministic generator: failures reproduce from the seed alone.
  function random(seed: number) {
    let state = seed;
    return () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
  }

  const books = Array.from({ length: 200 }, (_, seed) => {
    const next = random(seed + 1);

    return Array.from({ length: 3 + Math.floor(next() * 30) }, (_, index) =>
      asset(
        `T${index}`,
        (next() * 0.05 + 0.001).toFixed(4),
        next() < 0.2 ? "0" : (next() * 12_000).toFixed(2),
        {
          assetClass: (["stock_us", "stock_br", "etf"] as const)[index % 3],
          unitPlaces: next() < 0.6 ? 0 : 4,
          executionPrice: (next() * 300 + 1).toFixed(2),
          paused: next() < 0.1,
        },
      ),
    );
  });

  it.each(["37.5", "500", "5000", "50000"])(
    "accounts for every cent of %s and stays within both budgets",
    (amount) => {
      for (const assets of books) {
        const result = plan(assets, {
          amount,
          minOrder: "250",
        });

        expect(accounted(result)).toBe(cents(amount));
        const budget = (rows: ContributionAsset[]) => {
          const held = (row: ContributionAsset) => Number(row.marketValue);
          const target = (row: ContributionAsset) => Number(row.targetWeight);
          const sum = (entries: ContributionAsset[], fn: typeof held) =>
            entries.reduce((n, r) => n + fn(r), 0);
          return Math.max(
            0,
            ((sum(assets, held) + Number(amount)) * sum(rows, target)) /
              sum(assets, target) -
              sum(rows, held),
          );
        };
        for (const order of result.orders) {
          const row = assets.find((entry) => entry.ticker === order.ticker);
          if (!row) throw new Error("Unexpected ticker");
          expect(row.paused).toBe(false);
          expect(Number(order.amount)).toBeGreaterThan(0);
          expect(Number(order.amount)).toBeLessThanOrEqual(
            budget([row]) + 1e-7,
          );
        }
        for (const group of result.mix) {
          const members = assets.filter(
            (row) => row.assetClass === group.assetClass,
          );
          if (group.assetClass !== "cash")
            expect(Number(group.amount)).toBeLessThanOrEqual(
              budget(members) + 1e-7,
            );
        }
      }
    },
  );

  it("never lowers the emptiest funded level when the cheque grows", () => {
    for (const assets of books) {
      const level = (amount: string) =>
        Math.min(
          ...assets
            .filter((entry) => !entry.paused)
            .map((entry) => {
              const order = plan(
                assets.map((item) => ({
                  ...item,
                  assetClass: "stock_us",
                  unitPlaces: 4,
                })),
                { amount, maxOrders: 100 },
              ).orders.find((item) => item.ticker === entry.ticker);

              return (
                (Number(entry.marketValue) + Number(order?.amount ?? 0)) /
                Number(entry.targetWeight)
              );
            }),
        );

      expect(level("5000")).toBeGreaterThanOrEqual(level("1000") - 1);
    }
  }, 20_000);
});

describe("planContribution: found by review", () => {
  it("never suggests a fraction the money cannot pay for", () => {
    const [order] = plan([
      asset("A", "1", "0", { executionPrice: "6000" }),
    ]).orders;

    // 1,000 / 6,000 = 0.16666…; 0.1667 would cost 1,000.20.
    expect(order?.units).toBe("0.1666");
  });

  it("keeps money that does not reach the smallest fraction", () => {
    const result = plan([asset("A", "1", "0", { executionPrice: "500" })], {
      amount: "0.01",
    });

    expect(result.orders).toEqual([]);
    expect(result.change).toBe("0.01");
  });

  it("spends within the amount when a unit costs a fraction of a cent more", () => {
    const [order] = plan([
      asset("A", "1", "0", { executionPrice: "0.204", unitPlaces: 0 }),
    ]).orders;

    expect(order?.units).toBe("4901.0000");
    // 4,901 × 0.204 = 999.804, charged as 999.81.
    expect(order?.amount).toBe("999.81");
  });

  it("does not overfill one asset while another sits empty beside a paused one", () => {
    const result = plan(
      [
        asset("A", "0.4", "0", { executionPrice: "10", unitPlaces: 0 }),
        asset("B", "0.1", "0", { executionPrice: "10", unitPlaces: 0 }),
        asset("C", "0.2", "900"),
        asset("D", "0.3", "0", { paused: true }),
      ],
      { amount: "800", maxOrders: 1 },
    );

    expect(amounts(result)).toEqual({ A: "640.00", B: "160.00" });
  });

  it("uses only the remaining room when half the plan is paused", () => {
    // Half the plan is on hold, so 100% is out of reach for the other half.
    const result = plan(
      [
        asset("A", "0.49", "1000"),
        asset("B", "0.01", "10"),
        asset("C", "0.5", "0", { paused: true }),
      ],
      { amount: "1000", minOrder: "250" },
    );

    expect(amounts(result)).toEqual({ B: "10.10" });
    expect(result.undeployed).toBe("989.90");
  });

  it("opens every order an empty book needs instead of overfilling some", () => {
    const targets = ["0.049", "0.027", "0.005", "0.053", "0.037", "0.829"];
    const result = plan(
      targets.map((target, index) => asset(`A${index}`, target, "0")),
      { amount: "13507.14", minOrder: "250", maxOrders: 3 },
    );

    expect(result.orders).toHaveLength(targets.length);
    for (const order of result.orders) {
      expect(Number(order.fillAfter)).toBeCloseTo(1, 3);
    }
  });

  it("plans fixed income as money, without units", () => {
    const result = plan([
      asset("CDB", "0.5", "0", { executionPrice: null, byValue: true }),
      asset("A", "0.5", "0"),
    ]);

    expect(result.orders.find((order) => order.ticker === "CDB")).toMatchObject(
      { amount: "500.00", units: null },
    );
    expect(accounted(result)).toBe(100_000);
  });

  it("charges what the units cost and returns the rest", () => {
    const result = plan([asset("A", "1", "0", { executionPrice: "6000" })]);

    expect(result.orders[0]).toMatchObject({
      units: "0.1666",
      amount: "999.60",
    });
    expect(result.change).toBe("0.40");
  });

  it("counts every rounded cent when whole and fractional orders mix", () => {
    const whole = { executionPrice: "1.006", unitPlaces: 0 };
    const assets = [
      asset("A", "0.3333", "0", whole),
      asset("B", "0.3333", "0", whole),
      asset("C", "0.3333", "0", { executionPrice: "1" }),
    ];
    const result = plan(assets, { amount: "6.03" });
    const spent = result.orders.reduce((total, order) => {
      const { executionPrice } =
        assets.find((entry) => entry.ticker === order.ticker) ?? {};
      return total + Number(order.units) * Number(executionPrice);
    }, 0);

    expect(spent).toBeLessThanOrEqual(6.03);
    expect(accounted(result)).toBe(603);
  });

  it("keeps the eight decimals of crypto, where the fourth is real money", () => {
    const result = plan([
      asset("BTC", "1", "0", { executionPrice: "500000", unitPlaces: 8 }),
    ]);

    expect(result.orders[0]?.units).toBe("0.00200000");
    expect(result.change).toBe("0.00");
  });

  it("does not take an exact 100% for an unreachable plan", () => {
    const result = plan(
      [
        asset("A", "0.96989999", "0"),
        asset("B", "0.03", "0"),
        asset("C", "0.0001", "0.10"),
      ],
      { amount: "999.90", maxOrders: 1 },
    );

    expect(result.orders.map((order) => order.ticker)).toEqual(["A", "B"]);
  });
});

describe("post-deposit budgets", () => {
  it("uses an overweight sibling's value even if it no longer has a target", () => {
    const result = plan([
      asset("SMALL", "0.3", "0"),
      asset("OLD", null, "800"),
      asset("ETF", "0.7", "200", { assetClass: "etf" }),
    ]);
    expect(amounts(result)).toEqual({ ETF: "1000.00" });
    expect(result.skipped).toContainEqual({
      ticker: "SMALL",
      reason: "class-limit",
      fill: "0.00000000",
    });
  });

  it("freezes a class and shares the rest across underweight classes", () => {
    const result = plan([
      asset("LAG", "0.25", "0"),
      asset("HOT", "0.25", "900"),
      asset("ETF", "0.25", "50", { assetClass: "etf" }),
      asset("CASH", "0.25", "50", { byValue: true }),
    ]);
    expect(amounts(result)).toEqual({
      LAG: "100.00",
      ETF: "450.00",
      CASH: "450.00",
    });
    expect(result.cashTotal).toBe("450.00");
    expect(result.distanceAfter).toBe("0.20000000");
  });

  it("counts a watch-only target without a price, without giving its budget away", () => {
    const result = plan([
      asset("WAIT", "0.8", "0", { executionPrice: null }),
      asset("HOT", "0.2", "0"),
    ]);
    expect(amounts(result)).toEqual({ HOT: "200.00" });
    expect(result.undeployed).toBe("800.00");
    expect(result.distanceBefore).toBeNull();
    expect(result.distanceAfter).toBe("0.80000000");
  });

  it("leaves no implicit order when an untargeted holding cannot be valued", () => {
    const result = plan([asset("OLD", null, null), asset("A", "1", "0")]);
    expect(result.unpriced).toEqual(["OLD"]);
    expect(result.orders).toHaveLength(0);
    expect(result.cashTotal).toBe("0.00");
    expect(result.distanceAfter).toBeNull();
  });

  it("values foreign units at spot and leaves exchange costs out of the book", () => {
    const result = plan([
      asset("US", "0.5", "0", { executionPrice: "125", spotPrice: "100" }),
      asset("CASH", "0.5", "0", { byValue: true }),
    ]);
    expect(result.fxCost).toBe("100.00");
    expect(result.orders.find((order) => order.ticker === "US")).toMatchObject({
      amount: "500.00",
      units: "4.0000",
      marketAdded: "400.00000000",
      fillAfter: "0.88888889",
    });
    expect(result.distanceAfter).toBe("0.05555556");
  });

  it("reopens a second order when the preferred first lot would strand money", () => {
    const result = plan(
      [
        asset("BIG", "0.5", "0", { executionPrice: "80", unitPlaces: 0 }),
        asset("CHEAP", "0.5", "20", { executionPrice: "10", unitPlaces: 0 }),
        asset("OLD", null, "100", { assetClass: "other" }),
      ],
      { amount: "100", maxOrders: 1 },
    );
    expect(amounts(result)).toEqual({ BIG: "80.00", CHEAP: "20.00" });
    expect(result.cashTotal).toBe("0.00");
  });
});

describe("binding purchase count", () => {
  const fixed = { maxOrders: 1, enforceOrderLimit: true };
  it("selects the largest executable tied position, keeps cash invested and labels the rest", () => {
    const assets = [
      asset("A", "0.25", "0"),
      asset("B", "0.55", "0"),
      asset("CASH", "0.20", "0", { byValue: true }),
    ];
    const result = plan(assets, fixed);
    expect(amounts(result)).toEqual({ B: "550.00", CASH: "200.00" });
    expect(result.cashTotal).toBe("450.00");
    expect(result.undeployed).toBe("250.00");
    expect(result.distanceAfter).toBe("0.25000000");
    expect(result.skipped).toContainEqual(
      expect.objectContaining({ ticker: "A", reason: "order-limit" }),
    );
    expect(amounts(plan([...assets].reverse(), fixed))).toEqual(
      amounts(result),
    );
    expect(plan(assets, { maxOrders: 1 }).orders).toHaveLength(3);
  });
  it("prioritizes lower fill over absolute size and retains the original class ceiling", () => {
    const result = plan(
      [
        asset("A", "0.25", "0"),
        asset("B", "0.55", "110", { assetClass: "stock_br" }),
        asset("CASH", "0.20", "100", { byValue: true }),
        asset("C", null, "200"),
      ],
      fixed,
    );
    expect(amounts(result)).toEqual({ A: "152.50", CASH: "182.00" });
    expect(accounted(result)).toBe(100000);
  });
  it("counts fixed income and never withdraws an unused surplus", () => {
    const result = plan(
      [
        asset("A", "0.5", "0", { assetClass: "fixed_income", byValue: true }),
        asset("B", "0.4", "0"),
        asset("CASH", "0.1", "1000", { byValue: true }),
      ],
      { ...fixed, amount: "100", reuseCash: "900" },
    );
    expect(amounts(result)).toEqual({ A: "550.00" });
    expect(result.cashUsed).toBe("450.00");
    expect(result.cashTotal).toBe("0.00");
  });
  it("does not reopen another line just to absorb rounding change", () => {
    const result = plan(
      [
        asset("BIG", "0.5", "0", { executionPrice: "80", unitPlaces: 0 }),
        asset("CHEAP", "0.5", "20", { executionPrice: "10", unitPlaces: 0 }),
        asset("OLD", null, "100", { assetClass: "other" }),
      ],
      { ...fixed, amount: "100" },
    );
    expect(amounts(result)).toEqual({ BIG: "80.00" });
    expect(result.change).toBe("20.00");
    expect(result.cashTotal).toBe("20.00");
  });
});

describe("purchaseFunding", () => {
  const orders = [
    { ticker: "A", currency: "BRL", amount: "100.12" },
    { ticker: "B", currency: "USD", amount: "15.43" },
    { ticker: "C", currency: "USD", amount: "10.22" },
    { ticker: "CASH", currency: "BRL", amount: "12" },
  ] as const;
  const fx = { usdBrlRate: "5", executionUsdBrlRate: "5.13" };
  it("excludes cash and uses the execution rate for USD purchases from BRL", () => {
    expect(purchaseFunding(orders, "BRL", fx)).toEqual({
      brazil: { amount: "100.12", native: null },
      abroad: { amount: "25.65", native: "5.00" },
    });
  });
  it("uses spot for the BRL equivalent in USD view and reports missing conversions", () => {
    expect(purchaseFunding(orders, "USD", fx).brazil).toEqual({
      amount: "100.12",
      native: "500.60",
    });
    expect(
      purchaseFunding(orders, "USD", { ...fx, usdBrlRate: null }).brazil
        ?.native,
    ).toBeNull();
    expect(
      purchaseFunding(orders, "BRL", { ...fx, executionUsdBrlRate: null })
        .abroad?.native,
    ).toBeNull();
    expect(purchaseFunding([], "BRL", fx)).toEqual({
      brazil: null,
      abroad: null,
    });
  });
});

describe("using existing cash", () => {
  const assets: [ContributionAsset, ContributionAsset] = [
    asset("A", "0.8", "500"),
    asset("CASH", "0.2", "500", { byValue: true }),
  ];
  it("reduces the withdrawal to keep a higher balance without changing the target", () => {
    const source = {
      brl: "500.004",
      displayCurrency: "BRL",
      usdBrlRate: null,
    } as const;
    const cap = (minimum: string) => maximumCashUse(source, minimum);
    expect(cap("375.01")).toBe("124.99");
    expect(cap("500")).toBe("0.00");
    expect(cap("500.01")).toBeNull();
    expect(cap("-1")).toBeNull();
    for (const [keep, used, left] of [
      ["375.01", "124.99", "375.01"],
      ["10", "280.00", "220.00"],
      ["500", "0.00", "500.00"],
    ] as const) {
      const result = plan(assets, {
        amount: "100",
        cashBalance: source,
        reuseCash: cap(keep) ?? undefined,
      });
      expect(result).toMatchObject({
        cashAvailable: "280.00",
        cashUsed: used,
        cashAfter: left,
      });
    }
  });

  it("backs a USD minimum with enough BRL even across ledger rounding", () => {
    const source = {
      brl: "2999.99",
      displayCurrency: "USD",
      usdBrlRate: "6",
    } as const;
    expect(maximumCashUse(source, "400")).toBe("99.99");
    expect(maximumCashUse(source, "500")).toBeNull();
    for (const usdBrlRate of [null, "0", "-1"])
      expect(maximumCashUse({ ...source, usdBrlRate }, "100")).toBeNull();
    // At 5.00000050 the BRL backing of USD 1.01 and the cost of a
    // USD 0.01 debit both round up by half a ledger unit.
    const fractional = { ...source, usdBrlRate: "5.00000050" };
    expect(maximumCashUse({ ...fractional, brl: "5.10000051" }, "1.01")).toBe(
      "0.00",
    );
    expect(maximumCashUse({ ...fractional, brl: "5.10000052" }, "1.01")).toBe(
      "0.01",
    );
  });

  it("includes the cash purchase and all unspent money only once in the final balance", () => {
    const fullCash = plan([asset("CASH", "1", "100", { byValue: true })], {
      amount: "25.01",
    });
    expect(fullCash.cashAfter).toBe("125.01");
    const idle = plan(
      assets.map((a) => ({ ...a, paused: true })),
      { amount: "25.01" },
    );
    expect(idle.cashAfter).toBe("525.01");
    expect(plan([asset("UNKNOWN", "1", null)]).cashAfter).toBeNull();
  });

  it("protects post-deposit cash and never treats a transfer as new money", () => {
    const defaultPlan = plan(assets, { amount: "100" });
    expect(defaultPlan.cashAvailable).toBe("280.00");
    expect(defaultPlan.cashUsed).toBe("0.00");
    const result = plan(assets, { amount: "100", reuseCash: "500" });
    expect(amounts(result)).toEqual({ A: "380.00" });
    expect(result).toMatchObject({
      cashUsed: "280.00",
      cashTotal: "0.00",
      change: "0.00",
      undeployed: "0.00",
      distanceAfter: "0.00000000",
    });
    expect(result.mix.find((row) => row.assetClass === "cash")).toMatchObject({
      amount: "-280.00",
      after: "0.20000000",
    });
    expect(result.orders[0]?.share).toBe("1.00000000");
  });
  it("only charges the portion of the surplus that completes an actual unit", () => {
    const result = plan(
      [{ ...assets[0], executionPrice: "120", unitPlaces: 0 }, assets[1]],
      { amount: "100", reuseCash: "210" },
    );
    expect(result.cashUsed).toBe("140.00");
    expect(result.cashAfter).toBe("360.00");
    expect(result.orders[0]).toMatchObject({
      amount: "240.00",
      units: "2.0000",
    });
    expect(result.change).toBe("0.00");
    expect(result.undeployed).toBe("0.00");
    expect(result.cashTotal).toBe("0.00");
  });
  it("uses no cash when paused, when excluded or when no order fits", () => {
    for (const i of [0, 1]) {
      const result = plan(
        assets.map((a, j) => ({ ...a, paused: i === j })),
        { amount: "100", reuseCash: "250" },
      );
      expect(result.cashUsed).toBe("0.00");
      expect(accounted(result)).toBe(10000);
    }
  });
  it("floors surplus against the unrounded balance and requires a USD rate", () => {
    for (const usdBrlRate of ["6", null]) {
      const result = plan(assets, {
        amount: "100",
        reuseCash: "500",
        cashBalance: { brl: "2999.99", displayCurrency: "USD", usdBrlRate },
      });
      expect(result.cashUsed).toBe(usdBrlRate ? "279.99" : "0.00");
    }
  });
});

describe("actual order cost", () => {
  const fill = {
    currency: "USD" as const,
    displayCurrency: "BRL" as const,
    quantity: "1.1",
    price: "99.997",
    fees: "1.23",
    planned: "550.00",
    usdBrlRate: "5.1",
  };
  it("counts fees and converts the same rounded total as monthly contributions", () => {
    expect(compareOrderCost(fill)).toEqual({
      native: "111.23",
      converted: "567.27",
      difference: "17.27",
    });
    expect(
      compareOrderCost({
        ...fill,
        displayCurrency: "USD",
        planned: "112",
        usdBrlRate: null,
      }),
    ).toMatchObject({ converted: "111.23", difference: "-0.77" });
    expect(
      compareOrderCost({
        ...fill,
        currency: "BRL",
        displayCurrency: "USD",
        planned: "21",
      }),
    ).toMatchObject({ converted: "21.81", difference: "0.81" });
  });
  it("never infers an actual FX rate from the planned price", () => {
    expect(compareOrderCost({ ...fill, usdBrlRate: null })).toEqual({
      native: "111.23",
      converted: null,
      difference: null,
    });
  });
});

describe("remaining cash after fills", () => {
  it("uses receipts rather than planned prices and waits for all of them", () => {
    expect(reconcileCash("5000", ["2539.63"], null)).toMatchObject({
      suggested: "2460.37",
      remaining: "2460.37",
    });
    expect(reconcileCash("5000", ["2539.63", null], null)).toBeNull();
    expect(reconcileCash("5000", [], null)).toBeNull();
  });
  it("never suggests a debit on a deposit line or a larger debit than agreed", () => {
    expect(reconcileCash("100", ["85", "55"], null)).toMatchObject({
      suggested: null,
      shortfall: "40.00",
    });
    expect(reconcileCash("100", ["85", "55"], "39.99")).toMatchObject({
      suggested: null,
      shortfall: "0.01",
    });
    expect(reconcileCash("100", ["85", "55"], "50")).toMatchObject({
      suggested: "40.00",
      remaining: "-40.00",
    });
    expect(reconcileCash("100", ["90"], "50")?.suggested).toBeNull();
  });
});

describe("funding confirmed in a checklist", () => {
  it("uses actual purchases plus deposits and subtracts reused cash only once", () => {
    expect(
      settledFunding("5000", ["2539.63", "150.12"], {
        amount: "2310.25",
        withdrawal: false,
      }),
    ).toEqual({
      purchases: "2689.75",
      cash: "2310.25",
      net: "5000.00",
      difference: "0.00",
    });
    expect(
      settledFunding("5000", ["5500.01"], { amount: "500", withdrawal: true }),
    ).toEqual({
      purchases: "5500.01",
      cash: "-500.00",
      net: "5000.01",
      difference: "0.01",
    });
    expect(
      settledFunding("200", ["50"], { amount: "75", withdrawal: true }),
    ).toMatchObject({ net: "-25.00", difference: "-225.00" });
  });
  it("reconciles all-cash deposits and all-purchase plans without counting a gap as savings", () => {
    expect(
      settledFunding("150", [], { amount: "130", withdrawal: false }),
    ).toMatchObject({ net: "130.00", difference: "-20.00" });
    expect(settledFunding("100", ["50.13", "49.86"], null)).toMatchObject({
      net: "99.99",
      difference: "-0.01",
    });
    expect(
      settledFunding("999999999999.99", ["999999999999.97", "0.02"], null)
        ?.difference,
    ).toBe("0.00");
  });
  it("withholds the total for skipped, external and unconverted lines", () => {
    expect(settledFunding("350", ["100", null], null)).toBeNull();
    expect(
      settledFunding("350", ["100"], { amount: null, withdrawal: false }),
    ).toBeNull();
    expect(settledFunding("350", [], null)).toBeNull();
  });
});

describe("stock exposure on the funded book", () => {
  it("compares the largest holdings at spot after costs, even when the previous leader has no order", () => {
    const result = plan(
      [
        asset("OLD", "0.1", "100"),
        asset("NEW", "0.9", "0", { executionPrice: "125", spotPrice: "100" }),
      ],
      { amount: "400" },
    );
    expect(amounts(result)).toEqual({ NEW: "400.00" });
    expect(result.stocks).toEqual({
      today: {
        tickers: ["OLD"],
        largest: "1.00000000",
        combined: "1.00000000",
      },
      after: {
        tickers: ["NEW", "OLD"],
        largest: "0.76190476",
        combined: "1.00000000",
      },
      target: {
        tickers: ["NEW", "OLD"],
        largest: "0.90000000",
        combined: "1.00000000",
      },
    });
  });
  it("counts unallocated funds and never reports exposure with a missing held price", () => {
    const result = plan([
      asset("A", "0.6", "0"),
      asset("HOLD", "0.6", "0", { paused: true }),
    ]);
    expect(result.cashTotal).toBe("500.00");
    expect(result.stocks?.today).toBeNull();
    expect(result.stocks?.after?.largest).toBe("0.50000000");
    expect(result.stocks?.target?.combined).toBe("1.00000000");
    expect(plan([asset("A", "0.8", null)]).stocks).toBeNull();
  });
});
