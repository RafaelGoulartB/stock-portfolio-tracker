import {
  type AssetClass,
  CASH_TICKER,
  type Currency,
} from "@portifolio-tracker/shared";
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
import { type StockComparison, stockExposure } from "./exposure";
import { targetFill } from "./plan-position";
import { convertMoney, tradeCashTotal } from "./positions";

/**
 * Contribution planner: fill the emptiest.
 *
 * A contribution raises the assets with the lowest `held / target` to one
 * common level, within the budget of each asset and its class. Cash competes
 * like any other target and also holds money that cannot be safely assigned.
 * See tasks/plan-contribution-score.md.
 */

const MONEY_PLACES = 2;
const RATIO_PLACES = 8;
/** Units are written with at least this many places. */
const UNIT_PLACES = 4;
const UNIT = 10n ** BigInt(SCALE);
const TWO = toDecimal("2");
const ONE_CENT = toDecimal("0.01");
export type ContributionAsset = {
  ticker: string;
  assetClass: AssetClass;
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
  /** Spot price in the display currency before any FX costs. */
  spotPrice: string | null;
  executionFxApplied: boolean;
  /** Decimal places its units trade in; `0` is whole units only (B3). */
  unitPlaces: number;
  /** Bought as an amount of money, without price or units: cash, fixed income. */
  byValue: boolean;
  /** Gets nothing this time: a pause rule, or the user left it out. */
  paused: boolean;
};

export type ContributionInput = {
  assets: readonly ContributionAsset[];
  /** The cheque, in the display currency. */
  amount: string;
  /** Optional maximum the user wants to use from existing surplus cash. */
  reuseCash?: string;
  /** Exact BRL balance prevents a rounded display value from funding too much. */
  cashBalance?: {
    brl: string;
    displayCurrency: Currency;
    usdBrlRate: string | null;
  };
  /** Preferred number of orders; a cheque too big for it opens more. */
  maxOrders: number;
  /** Enforce the count on non-cash purchases, parking any excess in cash. */
  enforceOrderLimit?: boolean;
  /** Smallest order worth placing, in the display currency. */
  minOrder: string;
};

export type ContributionOrder = {
  ticker: string;
  currency: Currency;
  /** What the units cost, rounded up to the cent. */
  amount: string;
  /** Value added to the portfolio at spot, excluding exchange costs. */
  marketAdded: string;
  /** Share of the whole cheque, `0`–`1`. */
  share: string;
  /** `null` for an asset bought by value. */
  units: string | null;
  executionFxApplied: boolean;
  /** `held / wanted` before and after this contribution; `1` is on plan. */
  fillBefore: string;
  fillAfter: string;
  /** Weight falls when new money arrives, before any of it is assigned. */
  fillAtDeposit: string;
  weightBefore: string | null;
  weightAtDeposit: string;
  weightAfter: string;
  target: string;
  /** Gross spending ceilings, before distributing money or deducting FX. */
  assetRoom: string;
  classRoom: string;
  classSpent: string;
};

/** Why a targeted asset gets nothing from this contribution. */
export type SkipReason =
  /** Already at or above the level the cheque can reach. */
  | "fuller"
  /** Below the level, but its order would be too small or one too many. */
  | "order-limit"
  | "class-limit"
  | "unit-too-large"
  | "paused"
  | "no-price";

export type ContributionPlan = {
  orders: ContributionOrder[];
  /** A missing holding prevents a reliable portfolio weight and order list. */
  unpriced: string[];
  stocks: StockComparison | null;
  mix: {
    assetClass: AssetClass;
    before: string | null;
    after: string;
    target: string;
    amount: string;
  }[];
  /** Left in cash because of pauses, unavailable assets or target limits. */
  undeployed: string;
  /** What does not complete another unit; stays in cash. */
  change: string;
  /** The cash order plus both kinds of remainder. */
  cashTotal: string;
  /** Cash position at spot after all proposed purchases and change. */
  cashAfter: string | null;
  /** Cash above its target after the fresh deposit, rounded down. */
  cashAvailable: string;
  /** Existing cash actually needed for purchases. Never a new deposit. */
  cashUsed: string;
  /** Estimated extra cost of exchanging currency, already in the orders. */
  fxCost: string;
  skipped: { ticker: string; reason: SkipReason; fill: string | null }[];
  /**
   * Half the sum of absolute differences between the invested weights and the
   * targets, `0`–`1`: the share of the book sitting in the wrong place.
   */
  distanceBefore: string | null;
  distanceAfter: string | null;
};

type Entry = {
  asset: ContributionAsset;
  held: Decimal;
  target: Decimal;
  /** `null` for an asset bought by value. */
  price: Decimal | null;
  /** Smallest amount this order may have. */
  floor: Decimal;
  /** Maximum spend at the post-deposit target, in the display currency. */
  room: Decimal;
  group: Group;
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

type Group = { held: Decimal; target: Decimal; room: Decimal };
type Split = { entries: Entry[]; amounts: Decimal[] };

function groupEntries(entries: Entry[]) {
  const groups = new Map<Group, Entry[]>();
  for (const entry of entries) {
    const members = groups.get(entry.group) ?? [];
    members.push(entry);
    groups.set(entry.group, members);
  }
  return groups;
}

/** Room at both levels. An overweight sibling consumes part of a class budget. */
function capacity(group: Group, members: Entry[]): Decimal {
  return min(group.room, sum(members.map((entry) => entry.room)));
}

/**
 * A class can hit its ceiling before the common fill reaches 100%. Freeze
 * those classes at their budgets, then share the rest among the others.
 * No class can bind twice. The original fill order survives filtering.
 */
function boundedFill(entries: Entry[], total: Decimal): Decimal[] {
  const fixed = new Map<Entry, Decimal>();
  let open = entries;
  let remaining = total;
  while (open.length > 0) {
    const amounts = fillLevel(open, remaining);
    const proposed = new Map(
      open.map((entry, i) => [entry, amounts[i] ?? ZERO]),
    );
    const previous = fixed.size;
    for (const [group, members] of groupEntries(open)) {
      const room = capacity(group, members);
      const requested = sum(
        members.map((entry) => proposed.get(entry) ?? ZERO),
      );
      if (requested <= room) continue;
      const bounded = fillLevel(members, room);
      members.forEach((entry, i) => {
        fixed.set(entry, bounded[i] ?? ZERO);
      });
      remaining = sub(remaining, room);
    }
    if (fixed.size === previous) {
      return entries.map(
        (entry) => fixed.get(entry) ?? proposed.get(entry) ?? ZERO,
      );
    }
    open = open.filter((entry) => !fixed.has(entry));
  }
  return entries.map((entry) => fixed.get(entry) ?? ZERO);
}

/** Prefer fewer orders only when doing so preserves the deployable amount. */
function limitOrders(initial: Split, total: Decimal, maxOrders: number): Split {
  let current = initial;
  while (true) {
    const orders = current.entries.flatMap((entry, index) => {
      const amount = current.amounts[index] ?? ZERO;
      return amount > ZERO
        ? [{ entry, amount, small: amount < entry.floor }]
        : [];
    });
    if (orders.length <= 1) return current;
    const groups = groupEntries(current.entries);
    const rooms = new Map(
      [...groups].map(([group, members]) => [
        group,
        sum(members.map((e) => e.room)),
      ]),
    );
    const available = sum(
      [...rooms].map(([group, room]) => min(group.room, room)),
    );
    const drop = orders
      .filter(({ small }) => small || orders.length > maxOrders)
      .sort(
        (a, b) =>
          Number(b.small) - Number(a.small) ||
          (a.amount === b.amount ? 0 : a.amount < b.amount ? -1 : 1),
      )
      .find(({ entry }) => {
        const room = rooms.get(entry.group) ?? ZERO;
        const lost = sub(
          min(entry.group.room, room),
          min(entry.group.room, sub(room, entry.room)),
        );
        return sub(available, lost) >= total;
      });
    if (!drop) return current;
    const entries = current.entries.filter((entry) => entry !== drop.entry);
    current = { entries, amounts: boundedFill(entries, total) };
  }
}

function toCents(value: Decimal): Decimal {
  return (value / ONE_CENT) * ONE_CENT;
}

/**
 * Express spendable BRL in the selected currency without rounding up. A
 * protected amount must remain in the ledger after a USD movement has been
 * converted back to BRL, so round its required BRL backing up to ledger units.
 */
function cashCapacity(
  source: NonNullable<ContributionInput["cashBalance"]>,
  keep: Decimal,
): Decimal | null {
  const rate =
    source.displayCurrency === "BRL"
      ? UNIT
      : toDecimal(source.usdBrlRate ?? "0");
  if (rate <= ZERO || keep < ZERO) return null;
  const needed = (keep * rate + UNIT - 1n) / UNIT;
  const left = sub(toDecimal(source.brl), needed);
  return left < ZERO ? null : (left * UNIT) / rate;
}

/** Per-deposit limit only. The cash target can further reduce actual use. */
export function maximumCashUse(
  source: NonNullable<ContributionInput["cashBalance"]>,
  minimum: string,
): string | null {
  const remaining = cashCapacity(source, toDecimal(minimum));
  return remaining === null
    ? null
    : formatDecimal(toCents(remaining), MONEY_PLACES);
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

/** Whole or fractional lot within a whole-cent budget. */
export function executablePurchase(
  money: Decimal,
  price: Decimal,
  places: number,
) {
  const units = unitsFor(toCents(money), price, places);
  return { units, cost: costOf(units, price) };
}

/** Largest executable order for this budget. Each charge rounds up separately. */
function purchase(entry: Entry, budget: Decimal): Settled {
  const money = toCents(min(entry.room, budget));
  if (entry.price === null) return { units: null, cost: money };
  return executablePurchase(money, entry.price, entry.asset.unitPlaces);
}

/**
 * Settle the continuous split, then use rounding change where there is still
 * room. Requote the entire order when topping it up so we never charge the
 * rounding of two separate trades. At most two passes, even for tiny prices.
 */
function settle(
  { entries, amounts }: Split,
  total: Decimal,
  eligible: Entry[],
) {
  const orders = new Map<string, Settled>();
  const spent = new Map<Group, Decimal>();
  let left = total;
  function buy(entry: Entry, extra: Decimal) {
    const previous = orders.get(entry.asset.ticker)?.cost ?? ZERO;
    const used = spent.get(entry.group) ?? ZERO;
    const budget = min(min(left, extra), sub(entry.group.room, used));
    const order = purchase(entry, add(previous, budget));
    const delta = sub(order.cost, previous);
    if (delta <= ZERO) return;
    orders.set(entry.asset.ticker, order);
    spent.set(entry.group, add(used, delta));
    left = sub(left, delta);
  }
  entries.forEach((entry, i) => {
    buy(entry, amounts[i] ?? ZERO);
  });
  // Prefer funded lines with the largest rounding shortfall. A cheaper
  // underweight asset can still receive money if the first lot did not fit.
  const candidates = entries
    .map((entry, i) => ({
      entry,
      shortfall: sub(
        amounts[i] ?? ZERO,
        orders.get(entry.asset.ticker)?.cost ?? ZERO,
      ),
    }))
    .sort((a, b) =>
      a.shortfall === b.shortfall ? 0 : a.shortfall > b.shortfall ? -1 : 1,
    );
  for (const { entry } of candidates) {
    if (left < ONE_CENT) break;
    buy(entry, left);
  }
  // A preferred short list might not be executable in whole units. Before
  // leaving change, reopen an omitted line if it can still fit.
  if (left >= ONE_CENT && eligible.length > entries.length) {
    const kept = new Set(entries);
    for (const entry of eligible) {
      if (left < ONE_CENT) break;
      if (!kept.has(entry)) buy(entry, left);
    }
  }
  return orders;
}

/** Share of the invested book that is not where the targets want it. */
export function allocationDistance(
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

/** Explicit zeroes describe an all-cash plan. Nulls alone mean no plan yet. */
export function assignedTargets(
  assets: readonly Pick<ContributionAsset, "ticker" | "targetWeight">[],
) {
  return assets.some(
    (row) => row.ticker !== CASH_TICKER && row.targetWeight !== null,
  );
}

/** Gross spending room, before any execution costs reduce market value. */
export function purchaseRoom(
  held: Decimal,
  target: Decimal,
  gross: Decimal,
  plan: Decimal,
) {
  return plan <= ZERO ? ZERO : max(ZERO, (gross * target) / plan - held);
}

export function planContribution(input: ContributionInput): ContributionPlan {
  const amount = toCents(max(ZERO, toDecimal(input.amount)));
  const minOrder = toDecimal(input.minOrder);
  // Everything invested counts toward the size of the book, target or not.
  const book = input.assets;
  const unpriced = book
    .filter((asset) => asset.marketValue === null)
    .map((asset) => asset.ticker);
  // Dropping an unpriced holding would inflate every other target. A
  // watch-only ticker, by contrast, has a known holding of zero.
  if (unpriced.length) {
    return {
      unpriced,
      stocks: null,
      mix: [],
      orders: [],
      skipped: unpriced.map((ticker) => ({
        ticker,
        reason: "no-price",
        fill: null,
      })),
      change: "0.00",
      undeployed: formatDecimal(amount, 2),
      cashTotal: "0.00",
      cashAfter: null,
      cashAvailable: "0.00",
      cashUsed: "0.00",
      fxCost: "0.00",
      distanceBefore: null,
      distanceAfter: null,
    };
  }
  const heldBefore = book.map((asset) => toDecimal(asset.marketValue ?? "0"));
  const targets = book.map((asset) => toDecimal(asset.targetWeight ?? "0"));
  const bookValue = sum(heldBefore);
  const plan = sum(targets);
  /** `held / wanted`, where wanted is the target's share of the whole book. */
  const fill = (held: Decimal, target: Decimal, total: Decimal): string =>
    formatDecimal(targetFill(held, target, total, plan), RATIO_PLACES);

  const afterDeposit = add(bookValue, amount);
  const roomFor = (held: Decimal, target: Decimal) =>
    purchaseRoom(held, target, afterDeposit, plan);
  const groups = new Map<AssetClass, Group>();
  for (const asset of book) {
    const group = groups.get(asset.assetClass) ?? {
      held: ZERO,
      target: ZERO,
      room: ZERO,
    };
    group.held = add(group.held, toDecimal(asset.marketValue ?? "0"));
    group.target = add(group.target, toDecimal(asset.targetWeight ?? "0"));
    group.room = roomFor(group.held, group.target);
    groups.set(asset.assetClass, group);
  }

  const cash = groups.get("cash");
  let availableCash = ZERO;
  if (
    cash &&
    plan > ZERO &&
    !book.some((asset) => asset.ticker === CASH_TICKER && asset.paused)
  ) {
    const source = input.cashBalance;
    const balance = source ? (cashCapacity(source, ZERO) ?? ZERO) : cash.held;
    // Compute the surplus against the larger book, and never increase the
    // book itself when moving existing cash between assets.
    const surplus =
      (min(balance, cash.held) * plan - afterDeposit * cash.target) / plan;
    availableCash = toCents(max(ZERO, surplus));
  }
  const budget = add(
    amount,
    min(availableCash, toCents(max(ZERO, toDecimal(input.reuseCash ?? "0")))),
  );
  const priced: Entry[] = [];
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

    const group = groups.get(asset.assetClass);
    if (!group) throw new Error("Missing contribution class");
    const room = roomFor(held, target);
    const entry: Entry = {
      group,
      room,
      asset,
      held,
      target,
      price: asset.byValue ? null : price,
      floor: asset.unitPlaces === 0 ? max(minOrder, price ?? ZERO) : minOrder,
    };
    priced.push(entry);
    const reason =
      room <= ZERO
        ? "fuller"
        : group.room <= ZERO
          ? "class-limit"
          : purchase(entry, min(budget, group.room)).cost === ZERO
            ? "unit-too-large"
            : null;
    if (reason) {
      skipped.push({
        ticker: asset.ticker,
        reason,
        fill: fill(held, target, bookValue),
      });
      continue;
    }
    eligible.push(entry);
  }

  eligible.sort(
    (a, b) =>
      compareRatio(a.held, a.target, b.held, b.target) ||
      a.asset.ticker.localeCompare(b.asset.ticker),
  );

  const available = (entries: Entry[]) =>
    min(
      budget,
      toCents(
        sum(
          [...groupEntries(entries)].map(([group, members]) =>
            capacity(group, members),
          ),
        ),
      ),
    );
  let deployable = available(priced);
  const total = available(eligible);
  const level = boundedFill(eligible, total);
  const maxOrders = Math.max(1, input.maxOrders);
  const split = limitOrders(
    { entries: eligible, amounts: level },
    total,
    maxOrders,
  );
  let bought = settle(split, total, eligible);
  const deferred = new Set<Entry>();
  if (input.enforceOrderLimit && bought.size > maxOrders) {
    // Limit executable purchases only. Cash is an investment and also the
    // destination for unspent money, so it never consumes a purchase slot.
    // Keep the lowest fills. For equal fills prefer larger executable orders.
    const candidates = eligible.filter(
      ({ asset }) => asset.ticker !== CASH_TICKER && bought.has(asset.ticker),
    );
    if (candidates.length > maxOrders) {
      candidates.sort((a, b) => {
        const byFill = compareRatio(a.held, a.target, b.held, b.target);
        if (byFill) return byFill;
        const left = bought.get(a.asset.ticker)?.cost ?? ZERO;
        const right = bought.get(b.asset.ticker)?.cost ?? ZERO;
        return left === right ? 0 : left > right ? -1 : 1;
      });
      const keep = new Set(candidates.slice(0, maxOrders));
      const selected = eligible.filter(
        (entry) => entry.asset.ticker === CASH_TICKER || keep.has(entry),
      );
      for (const entry of candidates.slice(maxOrders)) deferred.add(entry);
      // Refill against the original book and classes. Removing a ticker
      // from the budget itself would distort the other targets.
      deployable = available(selected);
      bought = settle(
        { entries: selected, amounts: boundedFill(selected, deployable) },
        deployable,
        selected,
      );
    }
  }
  const spentByGroup = new Map<Group, Decimal>();
  for (const { asset, group } of eligible) {
    const cost = bought.get(asset.ticker)?.cost ?? ZERO;
    spentByGroup.set(group, add(spentByGroup.get(group) ?? ZERO, cost));
  }
  eligible.forEach((entry, index) => {
    if (bought.has(entry.asset.ticker)) return;
    const room = sub(entry.group.room, spentByGroup.get(entry.group) ?? ZERO);
    skipped.push({
      ticker: entry.asset.ticker,
      reason:
        deferred.has(entry) || (level[index] ?? ZERO) > ZERO
          ? "order-limit"
          : room < ONE_CENT && entry.group.room < budget
            ? "class-limit"
            : "fuller",
      fill: fill(entry.held, entry.target, bookValue),
    });
  });

  const invested = sum([...bought.values()].map((order) => order.cost));
  const remainder = max(ZERO, sub(amount, invested));
  const cashUsed = max(ZERO, sub(invested, amount));
  const cashTotal = add(bought.get(CASH_TICKER)?.cost ?? ZERO, remainder);
  const cashDelta = sub(cashTotal, cashUsed);
  const added = new Map<string, Decimal>();
  let fxCost = ZERO;
  for (const { asset, price } of eligible) {
    const order = bought.get(asset.ticker);
    if (!order) continue;
    if (
      asset.executionFxApplied &&
      price !== null &&
      order.units !== null &&
      asset.spotPrice !== null
    ) {
      fxCost = add(
        fxCost,
        mul(order.units, sub(price, toDecimal(asset.spotPrice))),
      );
    }
    added.set(
      asset.ticker,
      order.units === null || price === null
        ? order.cost
        : mul(
            order.units,
            asset.spotPrice === null ? price : toDecimal(asset.spotPrice),
          ),
    );
  }
  const bookAfter = sub(
    add(bookValue, add(sum([...added.values()]), remainder)),
    cashUsed,
  );
  const heldAfter = book.map((asset, i) =>
    add(
      heldBefore[i] ?? ZERO,
      asset.ticker === CASH_TICKER
        ? cashDelta
        : (added.get(asset.ticker) ?? ZERO),
    ),
  );
  if (!book.some((asset) => asset.ticker === CASH_TICKER)) {
    heldAfter.push(remainder);
    targets.push(ZERO);
  }
  const mix: ContributionPlan["mix"] = [];
  for (const [assetClass, group] of groups) {
    if (assetClass !== "cash" && group.held === ZERO && group.target === ZERO)
      continue;
    const afterwards = sum(
      heldAfter.filter((_, index) => book[index]?.assetClass === assetClass),
    );
    const spend =
      assetClass === "cash" ? cashDelta : (spentByGroup.get(group) ?? ZERO);
    mix.push({
      assetClass,
      before:
        bookValue > ZERO ? formatDecimal(div(group.held, bookValue)) : null,
      after: formatDecimal(
        bookAfter > ZERO ? div(afterwards, bookAfter) : ZERO,
      ),
      target: formatDecimal(plan > ZERO ? div(group.target, plan) : ZERO),
      amount: formatDecimal(spend, MONEY_PLACES),
    });
  }
  if (!groups.has("cash") && remainder > ZERO) {
    mix.push({
      assetClass: "cash",
      before: bookValue > ZERO ? "0.00000000" : null,
      after: formatDecimal(div(remainder, bookAfter)),
      target: "0.00000000",
      amount: formatDecimal(remainder, MONEY_PLACES),
    });
  }
  mix.sort(
    (a, b) =>
      b.target.localeCompare(a.target) ||
      a.assetClass.localeCompare(b.assetClass),
  );
  const orders = eligible
    .flatMap((entry): (ContributionOrder & { raw: Decimal })[] => {
      const order = bought.get(entry.asset.ticker);
      if (order === undefined) return [];
      const { units, cost: money } = order;
      const finalValue = add(
        entry.held,
        entry.asset.ticker === CASH_TICKER
          ? cashDelta
          : (added.get(entry.asset.ticker) ?? ZERO),
      );

      return [
        {
          raw: money,
          ticker: entry.asset.ticker,
          currency: entry.asset.currency,
          amount: formatDecimal(money, MONEY_PLACES),
          marketAdded: formatDecimal(added.get(entry.asset.ticker) ?? ZERO),
          share: formatDecimal(div(money, add(amount, cashUsed)), RATIO_PLACES),
          units:
            units === null
              ? null
              : formatDecimal(
                  units,
                  Math.max(UNIT_PLACES, entry.asset.unitPlaces),
                ),
          executionFxApplied: entry.asset.executionFxApplied,
          fillBefore: fill(entry.held, entry.target, bookValue),
          fillAfter: fill(finalValue, entry.target, bookAfter),
          fillAtDeposit: fill(entry.held, entry.target, afterDeposit),
          weightBefore:
            bookValue > ZERO ? formatDecimal(div(entry.held, bookValue)) : null,
          weightAtDeposit: formatDecimal(div(entry.held, afterDeposit)),
          weightAfter: formatDecimal(
            bookAfter > ZERO ? div(finalValue, bookAfter) : ZERO,
          ),
          target: formatDecimal(div(entry.target, plan)),
          assetRoom: formatDecimal(toCents(entry.room), MONEY_PLACES),
          classRoom: formatDecimal(toCents(entry.group.room), MONEY_PLACES),
          classSpent: formatDecimal(
            spentByGroup.get(entry.group) ?? ZERO,
            MONEY_PLACES,
          ),
        },
      ];
    })
    .sort((a, b) => (a.raw === b.raw ? 0 : a.raw > b.raw ? -1 : 1))
    .map(({ raw: _raw, ...order }) => order);

  return {
    orders,
    unpriced,
    stocks: {
      today: stockExposure(book, bookValue, (_, index) => heldBefore[index]),
      after: stockExposure(book, bookAfter, (_, index) => heldAfter[index]),
      target: stockExposure(book, plan, (_, index) => targets[index]),
    },
    mix,
    cashTotal: formatDecimal(cashTotal, MONEY_PLACES),
    cashAfter: formatDecimal(add(cash?.held ?? ZERO, cashDelta), MONEY_PLACES),
    cashUsed: formatDecimal(cashUsed, MONEY_PLACES),
    cashAvailable: formatDecimal(availableCash, MONEY_PLACES),
    fxCost: formatDecimal(fxCost, MONEY_PLACES),
    undeployed: formatDecimal(max(ZERO, sub(amount, deployable)), MONEY_PLACES),
    change: formatDecimal(
      max(ZERO, sub(min(amount, deployable), invested)),
      MONEY_PLACES,
    ),
    skipped,
    distanceBefore:
      bookValue > ZERO
        ? formatDecimal(allocationDistance(heldBefore, targets), RATIO_PLACES)
        : null,
    distanceAfter: formatDecimal(
      allocationDistance(heldAfter, targets),
      RATIO_PLACES,
    ),
  };
}

/** Purchase funding by native currency. Cash has a separate confirmation. */
export function purchaseFunding(
  orders: readonly Pick<ContributionOrder, "ticker" | "currency" | "amount">[],
  displayCurrency: Currency,
  fx: { usdBrlRate: string | null; executionUsdBrlRate: string | null },
) {
  const subtotal = (currency: Currency, rate: string | null) => {
    const value = sum(
      orders
        .filter(
          (order) =>
            order.ticker !== CASH_TICKER && order.currency === currency,
        )
        .map((order) => toDecimal(order.amount)),
    );
    if (value === ZERO) return null;
    const amount = formatDecimal(value, MONEY_PLACES);
    const native =
      displayCurrency !== currency && rate && toDecimal(rate) > ZERO
        ? convertMoney(amount, displayCurrency, currency, rate)
        : null;
    return { amount, native };
  };
  return {
    brazil: subtotal("BRL", fx.usdBrlRate),
    abroad: subtotal("USD", fx.executionUsdBrlRate),
  };
}

/** Compare a broker fill with a frozen order using the ledger's money rules. */
export function compareOrderCost(input: {
  planned: string;
  currency: Currency;
  displayCurrency: Currency;
  quantity: string;
  price: string;
  fees: string;
  usdBrlRate: string | null;
}) {
  const native = tradeCashTotal({ ...input, side: "buy" });
  const converted =
    input.currency === input.displayCurrency
      ? native
      : input.usdBrlRate
        ? convertMoney(
            native,
            input.currency,
            input.displayCurrency,
            input.usdBrlRate,
          )
        : null;
  return {
    native,
    converted,
    difference:
      converted === null
        ? null
        : formatDecimal(
            sub(toDecimal(converted), toDecimal(input.planned)),
            MONEY_PLACES,
          ),
  };
}

function receiptTotal(receipts: readonly (string | null)[]) {
  let total = ZERO;
  for (const value of receipts) {
    if (value === null) return null;
    total = add(total, toDecimal(value));
  }
  return total;
}

/**
 * Only this checklist's confirmations, expressed in its frozen currency.
 * A missing receipt may be a trade recorded elsewhere. It is never zero.
 * The net can be negative if more cash was withdrawn than was spent.
 */
export function settledFunding(
  fresh: string,
  receipts: readonly (string | null)[],
  cash: { amount: string | null; withdrawal: boolean } | null,
) {
  if (!receipts.length && !cash) return null;
  const purchases = receiptTotal(receipts);
  if (purchases === null || cash?.amount === null) return null;
  const movement = toDecimal(cash?.amount ?? "0");
  const signedCash = cash?.withdrawal ? -movement : movement;
  const net = add(purchases, signedCash);
  return {
    purchases: formatDecimal(purchases, MONEY_PLACES),
    cash: formatDecimal(signedCash, MONEY_PLACES),
    net: formatDecimal(net, MONEY_PLACES),
    difference: formatDecimal(sub(net, toDecimal(fresh)), MONEY_PLACES),
  };
}

/**
 * Compare actual purchases to the fresh deposit. A skipped order may have
 * been imported elsewhere, so do not guess when any receipt is absent.
 * A higher cost can never authorize a new or larger withdrawal.
 */
export function reconcileCash(
  fresh: string,
  receipts: readonly (string | null)[],
  withdrawalLimit: string | null,
) {
  const purchases = receiptTotal(receipts);
  if (!receipts.length || purchases === null) return null;
  const left = sub(toDecimal(fresh), purchases);
  const result = formatDecimal(left, MONEY_PLACES);
  const withdrawal = withdrawalLimit !== null;
  const shortfall = max(ZERO, -left - toDecimal(withdrawalLimit ?? "0"));
  const canApply = withdrawal ? left < ZERO && shortfall === ZERO : left > ZERO;
  return {
    remaining: result,
    shortfall: formatDecimal(shortfall, MONEY_PLACES),
    suggested: canApply
      ? formatDecimal(withdrawal ? -left : left, MONEY_PLACES)
      : null,
  };
}
