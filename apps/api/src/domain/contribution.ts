import type { Currency } from "@portifolio-tracker/shared";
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
const UNIT_PLACES = 4;
const UNIT = 10n ** BigInt(SCALE);
const TWO = toDecimal("2");
const TWO_UNITS = 2n;
const ONE_CENT = toDecimal("0.01");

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
  /** True when the market only trades whole units (B3). */
  wholeUnits: boolean;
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
  amount: string;
  /** Share of the whole cheque, `0`–`1`. */
  share: string;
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
  /** What whole units could not absorb; stays in cash. */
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
 * Splits `total` so that every funded entry ends at the same `held / target`
 * and none could have been raised less: the closed form of water filling.
 * Entries must be sorted by fill, emptiest first. Rounding dust lands on the
 * emptiest entry, so the split always adds up to `total`.
 */
function fillLevel(entries: readonly Entry[], total: Decimal): Decimal[] {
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

  const pool = add(total, held);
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
 * stops as soon as a drop would push another asset past its own target, so a
 * large cheque opens more orders instead of overfilling a few.
 */
function limitOrders(
  eligible: readonly Entry[],
  total: Decimal,
  maxOrders: number,
): Split {
  const evenHeld = add(total, sum(eligible.map((entry) => entry.held)));
  const evenTarget = sum(eligible.map((entry) => entry.target));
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
          evenHeld,
          evenTarget,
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

    if (!entry.asset.wholeUnits || entry.price === null) {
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
  const amount = max(ZERO, toDecimal(input.amount));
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

    if (asset.marketValue === null || price === null || price <= ZERO) {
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
      price,
      floor: asset.wholeUnits ? max(minOrder, price) : minOrder,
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
    ? limitOrders(eligible, toInvest, Math.max(1, input.maxOrders))
    : { entries: [], amounts: [] };
  roundUnits(split);

  const bought = new Map<string, Decimal>();
  let dust = toInvest;
  let fractional: string | null = null;

  split.entries.forEach((entry, index) => {
    const cents = toCents(split.amounts[index] ?? ZERO);
    if (cents <= ZERO) return;

    bought.set(entry.asset.ticker, cents);
    dust = sub(dust, cents);
    if (
      !entry.asset.wholeUnits &&
      (fractional === null || cents > (bought.get(fractional) ?? ZERO))
    ) {
      fractional = entry.asset.ticker;
    }
  });

  // Cents lost to rounding fit in any order that trades in fractions.
  if (fractional !== null && dust > ZERO) {
    bought.set(fractional, add(bought.get(fractional) ?? ZERO, toCents(dust)));
  }

  eligible.forEach((entry, index) => {
    if (bought.has(entry.asset.ticker)) return;
    skipped.push({
      ticker: entry.asset.ticker,
      reason: (level[index] ?? ZERO) > ZERO ? "order-limit" : "fuller",
      fill: fill(entry.held, entry.target, bookValue),
    });
  });

  const invested = sum([...bought.values()]);
  const bookAfter = add(bookValue, invested);
  const orders = eligible
    .flatMap((entry): (ContributionOrder & { raw: Decimal })[] => {
      const money = bought.get(entry.asset.ticker);
      if (money === undefined) return [];

      return [
        {
          raw: money,
          ticker: entry.asset.ticker,
          currency: entry.asset.currency,
          amount: formatDecimal(money, MONEY_PLACES),
          share: formatDecimal(div(money, amount), RATIO_PLACES),
          units:
            entry.price === null
              ? null
              : entry.asset.wholeUnits
                ? // Cent rounding may shave a unit's last fraction of a cent.
                  formatDecimal(
                    ((money + entry.price / TWO_UNITS) / entry.price) * UNIT,
                    UNIT_PLACES,
                  )
                : formatDecimal(div(money, entry.price), UNIT_PLACES),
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
          add(value, bought.get(book[index]?.ticker ?? "") ?? ZERO),
        ),
        targets,
      ),
      RATIO_PLACES,
    ),
  };
}
