/**
 * Offline, deterministic replay of contribution mechanics. No provider, user
 * data or historical prices. Run with `pnpm --filter @portifolio-tracker/api
 * exec tsx src/dev/contribution-scenarios.ts`.
 */
import assert from "node:assert/strict";
import {
  type AssetClass,
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  unitPlaces,
} from "@portifolio-tracker/shared";
import {
  type ContributionAsset,
  planContribution,
} from "../domain/contribution";
import {
  type Decimal,
  formatDecimal,
  mul,
  toDecimal,
  ZERO,
} from "../lib/decimal";

const ONE = toDecimal(1);
const CENT = toDecimal("0.01");
const MONTHS = 48;
const PATHS = 60;
const regimes = ["flat", "swing", "hold", "small", "crash"] as const;
type Regime = (typeof regimes)[number];
const groups = [
  ["stock_br", 6, "0.05"],
  ["stock_us", 5, "0.05"],
  ["etf", 2, "0.15"],
  ["crypto", 1, "0.03"],
  ["cash", 1, "0.12"],
] as const;
type Holding = ContributionAsset & {
  price: Decimal;
  held: Decimal;
  prior: Decimal;
  marketValue: string;
  targetWeight: string;
};
const sum = (items: Decimal[]) => items.reduce((a, b) => a + b, ZERO);
const abs = (n: Decimal) => (n < ZERO ? -n : n);
const cents = (n: Decimal) => formatDecimal(n, 2);

function randomSequence(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (BigInt(state) * ONE) / 2n ** 32n;
  };
}

function initialBook(random: () => Decimal, flat: boolean): Holding[] {
  return groups.flatMap(([assetClass, count, targetWeight]) =>
    Array.from({ length: count }, (_, i) => {
      const byValue = assetClass === "cash";
      const currency =
        assetClass === "stock_us" || assetClass === "etf" ? "USD" : "BRL";
      const price = {
        stock_br: toDecimal(20) + 110n * random(),
        stock_us: toDecimal(50) + 900n * random(),
        etf: toDecimal(100) + 3000n * random(),
        crypto: toDecimal(200000),
        cash: ONE,
      }[assetClass];
      const held = mul(
        60000n * toDecimal(targetWeight),
        flat ? ONE : ONE / 2n + random(),
      );
      return {
        ticker: byValue ? CASH_TICKER : `${assetClass}${i}`,
        assetClass,
        currency,
        byValue,
        targetWeight,
        unitPlaces: unitPlaces(assetClass, currency),
        executionFxApplied: currency === "USD",
        price,
        held,
        prior: ZERO,
        marketValue: cents(held),
        spotPrice: null,
        executionPrice: null,
        paused: false,
      };
    }),
  );
}

function advance(
  book: Holding[],
  month: number,
  regime: Regime,
  random: () => Decimal,
) {
  const macro = mul(random() - toDecimal("0.45"), toDecimal("0.10"));
  for (const asset of book) {
    const noise = mul(random() - ONE / 2n, toDecimal("0.16"));
    const brazil = asset.assetClass === "stock_br";
    const move =
      asset.byValue || regime === "flat"
        ? ZERO
        : regime === "swing"
          ? mul(-asset.prior, toDecimal("0.6")) + noise
          : regime === "crash" && month === 12 && brazil
            ? toDecimal("-0.60")
            : macro + noise;
    asset.prior = move;
    asset.price = mul(asset.price, ONE + move);
    asset.marketValue = cents(mul(asset.held, ONE + move));
    asset.held = toDecimal(asset.marketValue);
    asset.spotPrice = formatDecimal(asset.price);
    asset.executionPrice = formatDecimal(
      asset.executionFxApplied
        ? mul(asset.price, toDecimal("1.026"))
        : asset.price,
    );
    asset.paused =
      (regime === "crash" && brazil && month >= 12 && month < 24) ||
      (regime === "hold" && asset.assetClass === "etf" && month < 30);
  }
}

type Totals = {
  distance: Decimal;
  fees: Decimal;
  orders: number;
  tiny: number;
  aboveCash: Decimal;
};
function simulate(
  regime: Regime,
  reuse: boolean,
  strict: boolean,
  seed: number,
  totals: Totals,
) {
  const random = randomSequence(seed);
  const book = initialBook(random, regime === "flat");
  const cash = book.find((row) => row.ticker === CASH_TICKER);
  assert(cash);
  assert.equal(sum(book.map((row) => toDecimal(row.targetWeight))), ONE);
  const amount = toDecimal(regime === "small" ? 250 : 2000);
  for (let month = 0; month < MONTHS; month += 1) {
    advance(book, month, regime, random);
    const plan = planContribution({
      assets: book,
      amount: cents(amount),
      maxOrders: CONTRIBUTION_POLICY.maxOrders,
      minOrder: CONTRIBUTION_POLICY.minOrderBrl,
      enforceOrderLimit: strict,
      reuseCash: reuse ? cash.marketValue : "0",
    });
    if (strict)
      assert(
        plan.orders.filter((o) => o.ticker !== CASH_TICKER).length <=
          CONTRIBUTION_POLICY.maxOrders,
      );
    const used = toDecimal(plan.cashUsed);
    const remainder = toDecimal(plan.change) + toDecimal(plan.undeployed);
    const gross = sum(book.map((row) => row.held)) + amount;
    const available = new Map<AssetClass, Decimal>();
    for (const row of book) {
      const gap = gross * toDecimal(row.targetWeight) - row.held * ONE;
      available.set(
        row.assetClass,
        (available.get(row.assetClass) ?? ZERO) + gap,
      );
    }
    assert(used >= ZERO && used <= toDecimal(plan.cashAvailable));
    assert(reuse || used === ZERO);
    assert.equal(
      sum(plan.orders.map((order) => toDecimal(order.amount))) + remainder,
      amount + used,
    );
    assert.equal(
      new Set(plan.orders.map((order) => order.ticker)).size,
      plan.orders.length,
    );

    for (const order of plan.orders) {
      const asset = book.find((row) => row.ticker === order.ticker);
      assert(asset && !asset.paused);
      const cost = toDecimal(order.amount);
      assert(cost > ZERO && cost % CENT === ZERO);
      assert(
        (asset.held + cost) * ONE <= gross * toDecimal(asset.targetWeight),
      );
      const room = (available.get(asset.assetClass) ?? ZERO) - cost * ONE;
      assert(room >= ZERO);
      available.set(asset.assetClass, room);
      const units = order.units === null ? null : toDecimal(order.units);
      if (units !== null) {
        assert(
          units > ZERO && units % 10n ** BigInt(8 - asset.unitPlaces) === ZERO,
        );
        const exact = units * toDecimal(asset.executionPrice ?? "0");
        assert(exact <= cost * ONE && exact > (cost - CENT) * ONE);
        totals.orders++;
        if (cost < toDecimal(CONTRIBUTION_POLICY.minOrderBrl)) totals.tiny++;
      }
      const acquired = units === null ? cost : mul(units, asset.price);
      assert.equal(acquired, toDecimal(order.marketAdded));
      asset.held += acquired;
    }
    cash.held += remainder - used;
    assert.equal(plan.cashAfter, cents(cash.held));
    if (used > ZERO)
      assert(cash.held * ONE >= gross * toDecimal(cash.targetWeight));
    const final = sum(book.map((row) => row.held));
    assert(final <= gross && cash.held >= ZERO);
    // Rank the full book independently of the running selection in the planner.
    const leaders = book
      .filter(
        (row) =>
          row.held > ZERO &&
          (row.assetClass === "stock_br" || row.assetClass === "stock_us"),
      )
      .sort((a, b) =>
        a.held === b.held
          ? a.ticker < b.ticker
            ? -1
            : 1
          : a.held > b.held
            ? -1
            : 1,
      )
      .slice(0, 3);
    const projected = plan.stocks?.after;
    assert(projected);
    assert.deepEqual(
      projected.tickers,
      leaders.map((row) => row.ticker),
    );
    const weight = (value: Decimal) =>
      formatDecimal((value * ONE + final / 2n) / final);
    assert.equal(projected.largest, weight(leaders[0]?.held ?? ZERO));
    assert.equal(
      projected.combined,
      weight(sum(leaders.map((row) => row.held))),
    );
    // Independent total variation distance with just one final division.
    const distance =
      sum(
        book.map((row) =>
          abs(row.held * ONE - toDecimal(row.targetWeight) * final),
        ),
      ) /
      (2n * final);
    assert(
      abs(distance - toDecimal(plan.distanceAfter ?? "-1")) <=
        BigInt(book.length),
    );
    totals.distance += distance;
    totals.fees += toDecimal(plan.fxCost);
    const extra = (cash.held * ONE) / final - toDecimal(cash.targetWeight);
    if (extra > ZERO) totals.aboveCash += extra;
  }
}

const results = [];
for (const regime of regimes) {
  for (const reuse of [false, true]) {
    for (const strict of [false, true]) {
      const totals: Totals = {
        distance: ZERO,
        fees: ZERO,
        orders: 0,
        tiny: 0,
        aboveCash: ZERO,
      };
      for (let path = 0; path < PATHS; path += 1)
        simulate(regime, reuse, strict, path + 8, totals);
      const months = PATHS * MONTHS;
      results.push({
        regime,
        reuse,
        strict,
        "distance pp": cents((totals.distance * 100n) / BigInt(months)),
        "extra cash pp": cents((totals.aboveCash * 100n) / BigInt(months)),
        "orders/mo": (totals.orders / months).toFixed(2),
        "small orders/mo": (totals.tiny / months).toFixed(2),
        "FX BRL/mo": cents(totals.fees / BigInt(months)),
      });
    }
  }
}
console.table(results);
