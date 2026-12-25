import { CONTRIBUTION_POLICY, type Currency } from "@portifolio-tracker/shared";
import {
  add,
  type Decimal,
  div,
  formatDecimal,
  mul,
  SCALE,
  sub,
  toDecimal,
  ZERO,
} from "../lib/decimal";

/**
 * Contribution planner, v4: fill the emptiest.
 *
 * A contribution first refills the reserve, up to a share of the cheque, and
 * the rest raises the assets with the lowest `held / target` to one common
 * level. That level has no ceiling, so money always finds a destination and
 * never waits for a candidate. See `tasks/plan-contribution-score.md` for the
 * evidence behind each rule and behind the ones that were removed.
 */

const MONEY_PLACES = 2;
const RATIO_PLACES = 8;
/** Units are written with at least this many places. */
const UNIT_PLACES = 4;
const UNIT = 10n ** BigInt(SCALE);
const ONE = toDecimal("1");
const TWO = toDecimal("2");
const ONE_CENT = toDecimal("0.01");
/** Room for rounding when a level is compared with exactly 100%. */
const LEVEL_SLACK = toDecimal("1.000001");

export type ContributionAsset = {
  ticker: string;
  currency: Currency;
  /** The user's target, `null` or zero when the plan does not want more. */
  targetWeight: string | null;
  /**
   * Value held in the display currency: `"0"` for an asset not bought yet,
   * `null` for a holding nobody could price.
   */
  marketValue: string | null;
  /** Cost of one unit in the display currency, FX costs included. */
  executionPrice: string | null;
  executionFxApplied: boolean;
  /** Decimal places its units trade in; `0` is whole units only (B3). */
  unitPlaces: number;
  /** Bought as an amount of money, with no price or units (fixed income). */
  byValue: boolean;
  /** A pause rule stopped new money, and the user did not overrule it. */
  paused: boolean;
};

export type ContributionInput = {
  assets: readonly ContributionAsset[];
  /** The cheque, in the display currency. */
  amount: string;
  cash: string;
  /** Reserve the user wants, in the display currency; `null` when not set. */
  reserveGoal: string | null;
  /** Largest share of a cheque the reserve may take. */
  reserveShare: string;
  /** Preferred number of orders; a cheque too big for it opens more. */
  maxOrders: number;
  /** Smallest order worth placing, in the display currency. */
  minOrder: string;
};

export type ContributionOrder = {
  ticker: string;
  currency: Currency;
  /** What the units cost, rounded up to the cent. */
  amount: string;
  /** Share of the whole cheque, `0`–`1`. */
  share: string;
  /** `null` for an asset bought by value. */
  units: string | null;
  executionFxApplied: boolean;
  /** `held / wanted` before and after this contribution; `1` is on plan. */
  fillBefore: string;
  fillAfter: string;
};

/** Why a targeted asset gets nothing from this contribution. */
export type SkipReason =
  /** Already at or above the level the cheque can reach. */
  | "fuller"
  /** Below the level, but its order would be too small or one too many. */
  | "order-limit"
  | "paused"
  | "no-price";

export type ContributionPlan = {
  orders: ContributionOrder[];
  /** Goes to cash because the reserve is below its goal. */
  reserve: string;
  /** Goes to cash because no asset can receive money. */
  undeployed: string;
  /** What does not complete another unit; stays in cash. */
  change: string;
  skipped: { ticker: string; reason: SkipReason; fill: string | null }[];
  /**
   * Half the sum of absolute differences between the invested weights and the
   * targets, `0`–`1`: the share of the book sitting in the wrong place.
   */
  distanceBefore: string;
  distanceAfter: string;
};

type Entry = {
  asset: ContributionAsset;
  held: Decimal;
  target: Decimal;
  /** `null` for an asset bought by value. */
  price: Decimal | null;
  /** Smallest amount this order may have. */
  floor: Decimal;
};

function max(a: Decimal, b: Decimal): Decimal {
  return a > b ? a : b;
}

function min(a: Decimal, b: Decimal): Decimal {
  return a < b ? a : b;
}

function sum(values: readonly Decimal[]): Decimal {
  return values.reduce((total, value) => add(total, value), ZERO);
}

/** `a / b` against `c / d` without dividing; denominators are positive. */
function compareRatio(a: Decimal, b: Decimal, c: Decimal, d: Decimal): number {
  const left = a * d;
  const right = c * b;

  return left === right ? 0 : left < right ? -1 : 1;
}

/**
 * The level `pool / target` at which the first `funded` entries hold the same
 * `held / target`: the closed form of water filling. Entries must be sorted
 * by fill, emptiest first.
 */
function commonLevel(
  entries: readonly Entry[],
  total: Decimal,
): { pool: Decimal; target: Decimal; funded: number } {
  let held = ZERO;
  let target = ZERO;
  let funded = 0;

  for (const entry of entries) {
    // Stop once the current level no longer reaches the next entry.
    if (
      funded > 0 &&
      compareRatio(add(total, held), target, entry.held, entry.target) <= 0
    ) {
      break;
    }

    held = add(held, entry.held);
    target = add(target, entry.target);
    funded += 1;
  }

  return { pool: add(total, held), target, funded };
}

/**
 * Splits `total` so that every funded entry ends at the common level and none
 * could have been raised less. Rounding dust lands on the emptiest entry, so
 * the split always adds up to `total`.
 */
function fillLevel(entries: readonly Entry[], total: Decimal): Decimal[] {
  const { pool, target, funded } = commonLevel(entries, total);
  const amounts = entries.map((entry, index) =>
    index < funded
      ? max(ZERO, sub((pool * entry.target) / target, entry.held))
      : ZERO,
  );
  const dust = sub(total, sum(amounts));

  if (dust !== ZERO && amounts[0] !== undefined) {
    amounts[0] = max(ZERO, add(amounts[0], dust));
  }

  return amounts;
}

type Split = { entries: Entry[]; amounts: Decimal[] };

/**
 * Trades precision for fewer orders: drops the smallest order while there are
 * more than wanted, or while one is below its minimum, and solves again. It
 * stops as soon as a drop would push another asset past its target, so a
 * large cheque opens more orders instead of overfilling a few.
 *
 * `book / plan` is the level where an asset holds exactly its target. When so
 * much is on hold that even the widest split ends above it, nothing can stay
 * within its target; drops may then pass that split's level only by the band
 * that still reads as on plan.
 */
function limitOrders(
  eligible: readonly Entry[],
  total: Decimal,
  maxOrders: number,
  book: Decimal,
  plan: Decimal,
): Split {
  const level = commonLevel(eligible, total);
  const onTarget = mul(book, LEVEL_SLACK);
  const reachable = compareRatio(level.pool, level.target, onTarget, plan) <= 0;
  const capHeld = reachable
    ? onTarget
    : mul(level.pool, add(ONE, toDecimal(CONTRIBUTION_POLICY.onPlanBand)));
  const capTarget = reachable ? plan : level.target;
  let current: Split = {
    entries: [...eligible],
    amounts: fillLevel(eligible, total),
  };

  while (true) {
    const orders = current.amounts
      .map((amount, index) => ({
        amount,
        index,
        tooSmall: amount < (current.entries[index]?.floor ?? ZERO),
      }))
      .filter((order) => order.amount > ZERO);

    if (orders.length <= 1) break;

    const small = orders.filter((order) => order.tooSmall);
    if (small.length === 0 && orders.length <= maxOrders) break;

    const drop = (small.length > 0 ? small : orders).reduce((least, order) =>
      order.amount < least.amount ? order : least,
    );
    const entries = current.entries.filter((_, index) => index !== drop.index);
    const amounts = fillLevel(entries, total);
    const overfills = entries.some(
      (entry, index) =>
        (amounts[index] ?? ZERO) > ZERO &&
        compareRatio(
          add(entry.held, amounts[index] ?? ZERO),
          entry.target,
          capHeld,
          capTarget,
        ) > 0,
    );

    if (overfills) break;
    current = { entries, amounts };
  }

  return current;
}

/**
 * Rounds B3 orders down to whole units. The freed money tops up the largest
 * order that trades in fractions; without one it buys single extra units
 * where the shortfall is largest. Returns what no unit could absorb.
 */
function roundUnits({ entries, amounts }: Split): Decimal {
  const wanted = [...amounts];
  let freed = ZERO;
  let largestFractional = -1;

  entries.forEach((entry, index) => {
    const amount = amounts[index] ?? ZERO;
    if (amount <= ZERO) return;

    if (entry.asset.unitPlaces > 0 || entry.price === null) {
      if (
        largestFractional < 0 ||
        amount > (amounts[largestFractional] ?? ZERO)
      ) {
        largestFractional = index;
      }
      return;
    }

    const rounded = (amount / entry.price) * entry.price;
    freed = add(freed, sub(amount, rounded));
    amounts[index] = rounded;
  });

  if (largestFractional >= 0) {
    amounts[largestFractional] = add(amounts[largestFractional] ?? ZERO, freed);
    return ZERO;
  }

  while (true) {
    let best = -1;
    let bestShortfall = ZERO;

    entries.forEach((entry, index) => {
      if ((wanted[index] ?? ZERO) <= ZERO || entry.price === null) return;
      if (entry.price > freed) return;
      const shortfall = sub(wanted[index] ?? ZERO, amounts[index] ?? ZERO);

      if (best < 0 || shortfall > bestShortfall) {
        best = index;
        bestShortfall = shortfall;
      }
    });

    const price = entries[best]?.price;
    if (!price) return freed;

    amounts[best] = add(amounts[best] ?? ZERO, price);
    freed = sub(freed, price);
  }
}

function toCents(value: Decimal): Decimal {
  return (value / ONE_CENT) * ONE_CENT;
}

/** Units `money` can pay for, rounded down to `places` decimals. */
function unitsFor(money: Decimal, price: Decimal, places: number): Decimal {
  const step = 10n ** BigInt(SCALE - places);

  return ((money * UNIT) / price / step) * step;
}

/** What `units` cost, rounded up: a fraction of a cent is charged as one. */
function costOf(units: Decimal, price: Decimal): Decimal {
  const cent = UNIT * ONE_CENT;

  return ((units * price + cent - 1n) / cent) * ONE_CENT;
}

type Settled = { units: Decimal | null; cost: Decimal };

/**
 * Turns amounts into orders someone can place. Whole units settle first and
 * the largest divisible order takes what is left of them, so together they
 * never cost more than `total`; the difference is the change.
 */
function settle(
  { entries, amounts }: Split,
  total: Decimal,
): Map<string, Settled> {
  const orders = new Map<string, Settled>();
  const divisible: { entry: Entry; amount: Decimal }[] = [];
  const whole: { ticker: string; price: Decimal; units: Decimal }[] = [];
  let left = total;

  entries.forEach((entry, index) => {
    const amount = amounts[index] ?? ZERO;
    if (amount <= ZERO) return;

    if (entry.price === null || entry.asset.unitPlaces > 0) {
      divisible.push({ entry, amount });
      return;
    }

    const units = unitsFor(amount, entry.price, 0);
    if (units <= ZERO) return;
    whole.push({ ticker: entry.asset.ticker, price: entry.price, units });
    left = sub(left, costOf(units, entry.price));
  });

  // Cents rounded up on several orders can pass the total by a few of them.
  while (left < ZERO) {
    const cheapest = whole
      .filter((order) => order.units > ZERO)
      .reduce((a, b) => (b.price < a.price ? b : a));
    left = add(left, costOf(cheapest.units, cheapest.price));
    cheapest.units = sub(cheapest.units, UNIT);
    left = sub(left, costOf(cheapest.units, cheapest.price));
  }

  for (const { ticker, price, units } of whole) {
    if (units > ZERO) orders.set(ticker, { units, cost: costOf(units, price) });
  }

  divisible.sort((a, b) =>
    a.amount === b.amount ? 0 : a.amount < b.amount ? -1 : 1,
  );
  divisible.forEach(({ entry, amount }, index) => {
    const budget =
      index === divisible.length - 1 ? left : min(toCents(amount), left);
    const units =
      entry.price === null
        ? null
        : unitsFor(budget, entry.price, entry.asset.unitPlaces);
    // Money that does not reach the smallest fraction buys nothing.
    if (budget <= ZERO || units === ZERO) return;

    const cost =
      units === null || entry.price === null
        ? budget
        : costOf(units, entry.price);
    orders.set(entry.asset.ticker, { units, cost });
    left = sub(left, cost);
  });

  return orders;
}

/** Share of the invested book that is not where the targets want it. */
function distance(
  held: readonly Decimal[],
  targets: readonly Decimal[],
): Decimal {
  const book = sum(held);
  const plan = sum(targets);

  if (book <= ZERO || plan <= ZERO) return ZERO;

  return div(
    sum(
      held.map((value, index) => {
        const gap = sub(div(value, book), div(targets[index] ?? ZERO, plan));
        return gap < ZERO ? -gap : gap;
      }),
    ),
    TWO,
  );
}

/** The part of a cheque that refills the reserve. */
export function reserveSlice(input: {
  amount: string;
  cash: string;
  reserveGoal: string | null;
  reserveShare: string;
}): Decimal {
  if (input.reserveGoal === null) return ZERO;

  const missing = sub(toDecimal(input.reserveGoal), toDecimal(input.cash));

  return missing <= ZERO
    ? ZERO
    : toCents(
        min(
          missing,
          mul(toDecimal(input.amount), toDecimal(input.reserveShare)),
        ),
      );
}

export function planContribution(input: ContributionInput): ContributionPlan {
  const amount = toCents(max(ZERO, toDecimal(input.amount)));
  const minOrder = toDecimal(input.minOrder);
  // Everything invested counts toward the size of the book, target or not.
  const book = input.assets.filter((asset) => asset.marketValue !== null);
  const heldBefore = book.map((asset) => toDecimal(asset.marketValue ?? "0"));
  const targets = book.map((asset) => toDecimal(asset.targetWeight ?? "0"));
  const bookValue = sum(heldBefore);
  const plan = sum(targets);
  /** `held / wanted`, where wanted is the target's share of the whole book. */
  const fill = (held: Decimal, target: Decimal, total: Decimal): string =>
    formatDecimal(
      total <= ZERO || target <= ZERO
        ? ZERO
        : // Multiplied out so that thirds are divided, and rounded, only once.
          (held * plan * UNIT) / (total * target),
      RATIO_PLACES,
    );

  const eligible: Entry[] = [];
  const skipped: ContributionPlan["skipped"] = [];

  for (const asset of input.assets) {
    const target = toDecimal(asset.targetWeight ?? "0");
    if (target <= ZERO) continue;

    const price =
      asset.executionPrice === null ? null : toDecimal(asset.executionPrice);

    if (
      asset.marketValue === null ||
      (!asset.byValue && (price === null || price <= ZERO))
    ) {
      skipped.push({ ticker: asset.ticker, reason: "no-price", fill: null });
      continue;
    }

    const held = toDecimal(asset.marketValue);

    if (asset.paused) {
      skipped.push({
        ticker: asset.ticker,
        reason: "paused",
        fill: fill(held, target, bookValue),
      });
      continue;
    }

    eligible.push({
      asset,
      held,
      target,
      price: asset.byValue ? null : price,
      floor: asset.unitPlaces === 0 ? max(minOrder, price ?? ZERO) : minOrder,
    });
  }

  eligible.sort(
    (a, b) =>
      compareRatio(a.held, a.target, b.held, b.target) ||
      a.asset.ticker.localeCompare(b.asset.ticker),
  );

  const reserve = amount > ZERO ? reserveSlice(input) : ZERO;
  const toInvest = sub(amount, reserve);
  const investing = eligible.length > 0 && toInvest > ZERO;
  const level = investing ? fillLevel(eligible, toInvest) : [];
  const split = investing
    ? limitOrders(
        eligible,
        toInvest,
        Math.max(1, input.maxOrders),
        add(bookValue, toInvest),
        plan,
      )
    : { entries: [], amounts: [] };
  roundUnits(split);

  const bought = settle(split, toInvest);

  eligible.forEach((entry, index) => {
    if (bought.has(entry.asset.ticker)) return;
    skipped.push({
      ticker: entry.asset.ticker,
      reason: (level[index] ?? ZERO) > ZERO ? "order-limit" : "fuller",
      fill: fill(entry.held, entry.target, bookValue),
    });
  });

  const invested = sum([...bought.values()].map((order) => order.cost));
  const bookAfter = add(bookValue, invested);
  const orders = eligible
    .flatMap((entry): (ContributionOrder & { raw: Decimal })[] => {
      const order = bought.get(entry.asset.ticker);
      if (order === undefined) return [];
      const { units, cost: money } = order;

      return [
        {
          raw: money,
          ticker: entry.asset.ticker,
          currency: entry.asset.currency,
          amount: formatDecimal(money, MONEY_PLACES),
          share: formatDecimal(div(money, amount), RATIO_PLACES),
          units:
            units === null
              ? null
              : formatDecimal(
                  units,
                  Math.max(UNIT_PLACES, entry.asset.unitPlaces),
                ),
          executionFxApplied: entry.asset.executionFxApplied,
          fillBefore: fill(entry.held, entry.target, bookValue),
          fillAfter: fill(add(entry.held, money), entry.target, bookAfter),
        },
      ];
    })
    .sort((a, b) => (a.raw === b.raw ? 0 : a.raw > b.raw ? -1 : 1))
    .map(({ raw: _raw, ...order }) => order);

  return {
    orders,
    reserve: formatDecimal(reserve, MONEY_PLACES),
    undeployed: formatDecimal(
      eligible.length === 0 ? toInvest : ZERO,
      MONEY_PLACES,
    ),
    change: formatDecimal(
      eligible.length === 0 ? ZERO : sub(toInvest, invested),
      MONEY_PLACES,
    ),
    skipped,
    distanceBefore: formatDecimal(distance(heldBefore, targets), RATIO_PLACES),
    distanceAfter: formatDecimal(
      distance(
        heldBefore.map((value, index) =>
          add(value, bought.get(book[index]?.ticker ?? "")?.cost ?? ZERO),
        ),
        targets,
      ),
      RATIO_PLACES,
    ),
  };
}
