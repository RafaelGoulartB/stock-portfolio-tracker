import { CASH_TICKER, CONTRIBUTION_POLICY } from "@portifolio-tracker/shared";
import {
  type Decimal,
  div,
  formatDecimal,
  mul,
  SCALE,
  toDecimal,
  ZERO,
} from "../lib/decimal";
import {
  allocationDistance,
  assignedTargets,
  type ContributionAsset,
  executablePurchase,
  planContribution,
  purchaseRoom,
} from "./contribution";

type Intent =
  | { side: "buy"; amount: string }
  | { side: "sell"; quantity: string; heldQuantity: string };

type ComparisonInput = {
  assets: readonly ContributionAsset[];
  ticker: string;
  minOrder: string;
  /** Equal proportional rise and fall for the selected ticker. */
  shock: string;
  intent: Intent;
};

const ONE = toDecimal(1);
const money = (value: Decimal) => formatDecimal(value, 2);
const sum = (items: readonly Decimal[]) =>
  items.reduce((total, value) => total + value, ZERO);
const share = (value: Decimal, total: Decimal) =>
  total > ZERO ? formatDecimal(div(value, total)) : null;

/**
 * Compare an imagined single trade with a reference on the same balance
 * sheet. Buys use new money in both cases. Sale proceeds stay in cash.
 * No cost basis, previous price, anticipated return or gain affects the result.
 */
export function compareTrade({
  assets,
  ticker,
  minOrder,
  shock,
  intent,
}: ComparisonInput) {
  const selected = assets.findIndex((row) => row.ticker === ticker);
  const asset = assets[selected];
  const cash = assets.findIndex((row) => row.ticker === CASH_TICKER);
  if (!asset || asset.byValue || cash < 0)
    return { status: "unsupported" } as const;
  if (assets.some((row) => row.marketValue === null))
    return { status: "missing-price" } as const;
  const move = toDecimal(shock);
  if (move <= ZERO || move > ONE) return { status: "invalid-shock" } as const;
  const held = assets.map((row) => toDecimal(row.marketValue ?? "0"));
  const targets = assets.map((row) => toDecimal(row.targetWeight ?? "0"));
  const hasTargets = assignedTargets(assets);
  const plan = sum(targets);
  const classTotal = (values: Decimal[]) =>
    sum(values.filter((_, i) => assets[i].assetClass === asset.assetClass));
  const target = targets[selected];
  const classTarget = classTotal(targets);
  const snapshot = (values: Decimal[]) => {
    const total = sum(values);
    const value = values[selected];
    const difference = mul(value, move);
    return {
      weight: share(value, total),
      classWeight: share(classTotal(values), total),
      value: money(value),
      cash: money(values[cash]),
      distance:
        hasTargets && plan > ZERO && total > ZERO
          ? formatDecimal(allocationDistance(values, targets))
          : null,
      down: money(total - difference),
      up: money(total + difference),
    };
  };
  const baseline = [...held];
  const proposed = [...held];
  let units: Decimal;
  let amount: Decimal;
  let assetLimit = false;
  let classLimit = false;
  let referenceFx = ZERO;
  let proposedFx = ZERO;

  if (intent.side === "buy") {
    const budget = toDecimal(intent.amount);
    const price = toDecimal(asset.executionPrice ?? "0");
    const spot = toDecimal(asset.spotPrice ?? "0");
    if (price <= ZERO || spot <= ZERO)
      return { status: "missing-price" } as const;
    if (budget <= ZERO || budget % toDecimal("0.01") !== ZERO)
      return { status: "invalid-amount" } as const;
    const purchase = executablePurchase(budget, price, asset.unitPlaces);
    if (purchase.units <= ZERO) return { status: "lot" } as const;
    units = purchase.units;
    amount = purchase.cost;
    const gross = sum(held) + budget;
    assetLimit = amount > purchaseRoom(held[selected], target, gross, plan);
    classLimit =
      amount > purchaseRoom(classTotal(held), classTarget, gross, plan);
    proposed[selected] += mul(units, spot);
    proposed[cash] += budget - amount;
    if (asset.executionFxApplied) proposedFx = mul(units, price - spot);
    if (hasTargets) {
      const standard = planContribution({
        assets,
        minOrder,
        amount: intent.amount,
        maxOrders: CONTRIBUTION_POLICY.maxOrders,
      });
      const acquired = new Map(
        standard.orders.map((order) => [
          order.ticker,
          toDecimal(order.marketAdded),
        ]),
      );
      for (const [i, row] of assets.entries()) {
        baseline[i] +=
          i === cash
            ? toDecimal(standard.cashTotal)
            : (acquired.get(row.ticker) ?? ZERO);
      }
      referenceFx = toDecimal(standard.fxCost);
    } else baseline[cash] += budget;
  } else {
    units = toDecimal(intent.quantity);
    const owned = toDecimal(intent.heldQuantity);
    const step = 10n ** BigInt(SCALE - asset.unitPlaces);
    if (
      units <= ZERO ||
      units > owned ||
      (units !== owned && units % step !== ZERO)
    )
      return { status: "invalid-quantity" } as const;
    // Prorate the marked position itself. A full liquidation must release
    // exactly the displayed value even after currency conversion and splits.
    amount = toDecimal(money(div(held[selected] * units, owned * ONE)));
    if (amount <= ZERO) return { status: "lot" } as const;
    proposed[selected] -= amount;
    proposed[cash] += amount;
  }
  return {
    status: "ok",
    units: formatDecimal(units),
    amount: money(amount),
    hasTargets,
    assetLimit,
    classLimit,
    target: hasTargets ? share(target, plan) : null,
    classTarget: hasTargets ? share(classTarget, plan) : null,
    reference: { ...snapshot(baseline), fxCost: money(referenceFx) },
    proposed: { ...snapshot(proposed), fxCost: money(proposedFx) },
  } as const;
}
