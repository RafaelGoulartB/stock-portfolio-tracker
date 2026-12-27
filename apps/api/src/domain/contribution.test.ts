import { describe, expect, it } from "vitest";
import {
  type ContributionAsset,
  type ContributionInput,
  type ContributionPlan,
  planContribution,
} from "./contribution";

function asset(
  ticker: string,
  targetWeight: string | null,
  marketValue: string | null,
  overrides: Partial<ContributionAsset> = {},
): ContributionAsset {
  return {
    ticker,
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
      { ticker: "C", reason: "fuller", fill: "2.07692307" },
    ]);
  });

  it("measures emptiness against each target, not in money", () => {
    // B lacks more money, but A holds a smaller part of what it should.
    const result = plan([asset("A", "0.1", "50"), asset("B", "0.9", "9000")], {
      amount: "100",
    });

    expect(amounts(result)).toEqual({ A: "100.00" });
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

    expect(amounts(result)).toEqual({ B: "1000.00" });
    expect(result.skipped).toEqual([
      { ticker: "A", reason: "paused", fill: "0.00000000" },
    ]);
  });

  it("never reads a holding without a price as an empty one", () => {
    const result = plan([asset("A", "0.5", null), asset("B", "0.5", "500")]);

    expect(amounts(result)).toEqual({ B: "1000.00" });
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
        asset("B", "0.6", "7800"),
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
    expect(amounts(result)).toEqual({ A: "840.00", CASH: "160.00" });
    expect(result.change).toBe("0.00");
  });

  it("can be left out once without giving up its place in the plan", () => {
    const result = plan([
      cash("0.5", "0", { paused: true }),
      asset("A", "0.5", "500"),
    ]);

    expect(amounts(result)).toEqual({ A: "1000.00" });
    // Still measured against a plan where cash is half: 1,500 of 750 wanted.
    expect(result.orders[0]?.fillAfter).toBe("2.00000000");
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

  it("buys whole units and hands the rest to an order in fractions", () => {
    const result = plan([
      b3("PETR4", "0.5", "0", "33"),
      asset("VOO", "0.5", "0"),
    ]);

    expect(result.orders).toMatchObject([
      { ticker: "VOO", amount: "505.00", units: "5.0500" },
      { ticker: "PETR4", amount: "495.00", units: "15.0000" },
    ]);
    expect(result.change).toBe("0.00");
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

    expect(amounts(result)).toEqual({ CHEAP3: "200.00" });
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
          unitPlaces: next() < 0.6 ? 0 : 4,
          executionPrice: (next() * 300 + 1).toFixed(2),
          paused: next() < 0.1,
        },
      ),
    );
  });

  it.each(["37.5", "500", "5000", "50000"])(
    "accounts for every cent of %s and never moves away from the plan",
    (amount) => {
      for (const assets of books) {
        const result = plan(assets, {
          amount,
          minOrder: "250",
        });

        expect(accounted(result)).toBe(cents(amount));
        for (const order of result.orders) {
          expect(Number(order.amount)).toBeGreaterThan(0);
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
                assets.map((item) => ({ ...item, unitPlaces: 4 })),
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

  it("still drops a tiny order when everything ends above its target", () => {
    // Half the plan is on hold, so 100% is out of reach for the other half.
    const result = plan(
      [
        asset("A", "0.49", "1000"),
        asset("B", "0.01", "10"),
        asset("C", "0.5", "0", { paused: true }),
      ],
      { amount: "1000", minOrder: "250" },
    );

    expect(amounts(result)).toEqual({ A: "1000.00" });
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
