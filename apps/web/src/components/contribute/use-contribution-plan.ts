import {
  type AllocationRow,
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  unitPlaces,
} from "@portifolio-tracker/shared";
import { useMemo } from "react";
import type { RouterOutputs } from "@/lib/api";
import { parseMoneyInput } from "@/lib/numeric-input";
import {
  assignedTargets,
  type ContributionInput,
  type ContributionPlan,
  maximumCashUse,
  planContribution,
} from "../../../../api/src/domain/contribution";
import {
  executionPrice,
  usdBrlExecutionRate,
} from "../../../../api/src/domain/fx-execution";
import {
  div,
  formatDecimal,
  mul,
  toDecimal,
} from "../../../../api/src/lib/decimal";

export type AllocationData = RouterOutputs["allocation"]["list"];

/** A cheque large enough to never be limited by the number of orders. */
export const ALL_ORDERS = 500;

/** A deliberate 100% cash plan has explicit zeroes, unlike an unset plan. */
export function hasAssignedTargets(data: AllocationData) {
  return assignedTargets(data.rows);
}

/** Reprice new USD purchases only. Leave the shared quote cache and book at spot. */
export function withExecutionCost(
  data: AllocationData,
  totalCost: string | undefined,
): AllocationData {
  const spot = data.fx.usdBrlRate;
  const currency = data.summary.displayCurrency;
  if (totalCost === undefined || !spot || currency !== "BRL") return data;
  return {
    ...data,
    fx: {
      ...data.fx,
      executionUsdBrlRate: usdBrlExecutionRate(spot, totalCost),
    },
    rows: data.rows.map((row) => {
      if (!row.executionFxApplied || row.currency !== "USD") return row;
      const price = executionPrice(
        row.marketPrice,
        row.currency,
        currency,
        spot,
        totalCost,
      );
      return {
        ...row,
        executionPrice: price.price,
        executionFxApplied: price.fxApplied,
      };
    }),
  };
}

export type CashChoice = { mode: "use" | "keep"; text: string };
export type CashIssue = "empty" | "invalid" | { maximum: string | null } | null;

function cashBalance(data: AllocationData) {
  return {
    brl: data.cashBalanceBrl,
    displayCurrency: data.summary.displayCurrency,
    usdBrlRate: data.fx.usdBrlRate,
  };
}

/** Editing a limit cannot authorize cash use until there is a valid amount. */
export function readCashChoice(
  data: AllocationData,
  choice: CashChoice | null,
): { reuseCash?: string; issue: CashIssue } {
  if (!choice) return { issue: null };
  if (!choice.text.trim()) return { issue: "empty" };
  const value = parseMoneyInput(choice.text, data.summary.displayCurrency);
  if (!value || !/^\d{1,14}(\.\d{1,2})?$/.test(value) || toDecimal(value) <= 0n)
    return { issue: "invalid" };
  if (!data.cashBalanceBrl) return { issue: { maximum: null } };
  if (choice.mode === "use") return { reuseCash: value, issue: null };
  const source = cashBalance(data);
  const cap = maximumCashUse(source, value);
  return cap === null
    ? { issue: { maximum: maximumCashUse(source, "0") } }
    : { reuseCash: cap, issue: null };
}

export type PlanOptions = {
  /** Plain decimal in the display currency. */
  amount: string;
  maxOrders: number;
  enforceOrderLimit?: boolean;
  reuseCash?: string;
  /** Leaves cash out of this contribution only; its target stays. */
  ignoreCash: boolean;
  /** Assets on hold that this contribution includes anyway. */
  included: ReadonlySet<string>;
};

/** An exception covers only the pause, target and quote the user examined. */
export function pauseKey(row: AllocationRow) {
  return JSON.stringify([
    row.ticker,
    row.marketPrice,
    row.executionPrice,
    row.quoteObservation,
    row.plan.pause,
    row.targetWeight,
    row.plan.target,
  ]);
}

export type PauseReview = { key: string; note: string };

export function includedTickers(
  rows: AllocationRow[],
  reviews: ReadonlyMap<string, PauseReview>,
) {
  return new Set(
    rows
      .filter((row) => {
        const review = reviews.get(row.ticker);
        return (
          row.plan.pause && review?.key === pauseKey(row) && review.note.trim()
        );
      })
      .map((row) => row.ticker),
  );
}

/** Smallest worthwhile order in the display currency. */
function minOrder(data: AllocationData): string {
  const brl = CONTRIBUTION_POLICY.minOrderBrl;

  return data.summary.displayCurrency === "BRL" || data.fx.usdBrlRate === null
    ? brl
    : formatDecimal(div(toDecimal(brl), toDecimal(data.fx.usdBrlRate)), 2);
}

export function contributionInput(
  data: AllocationData,
  options: PlanOptions,
): ContributionInput {
  return {
    assets: data.rows.map((row) => ({
      ticker: row.ticker,
      assetClass: row.assetClass,
      spotPrice:
        row.executionFxApplied && row.marketPrice && data.fx.usdBrlRate
          ? formatDecimal(
              mul(toDecimal(row.marketPrice), toDecimal(data.fx.usdBrlRate)),
            )
          : row.executionPrice,
      currency: row.currency,
      targetWeight: row.targetWeight,
      marketValue: row.hasPosition ? row.marketValue : "0",
      executionPrice: row.executionPrice,
      executionFxApplied: row.executionFxApplied,
      unitPlaces: unitPlaces(row.assetClass, row.currency),
      byValue: row.assetClass === "cash" || row.assetClass === "fixed_income",
      paused:
        row.ticker === CASH_TICKER
          ? options.ignoreCash
          : row.plan.pause !== null && !options.included.has(row.ticker),
    })),
    amount: options.amount,
    reuseCash: options.reuseCash,
    cashBalance: data.cashBalanceBrl ? cashBalance(data) : undefined,
    maxOrders: options.maxOrders,
    enforceOrderLimit: options.enforceOrderLimit,
    minOrder: minOrder(data),
  };
}

export function buildContributionPlan(
  data: AllocationData,
  options: PlanOptions,
): ContributionPlan {
  return planContribution(contributionInput(data, options));
}

/** Cash above its target, in the display currency; `null` when there is none. */
export function cashAboveTarget(data: AllocationData): string | null {
  // Use the same currency floor and raw balance as the order budget.
  // Multiplying a displayed weight gap by book value can invent spare cents.
  const { cashAvailable } = buildContributionPlan(data, {
    amount: "0",
    ignoreCash: false,
    included: new Set(),
    maxOrders: ALL_ORDERS,
  });
  return cashAvailable === "0.00" ? null : cashAvailable;
}

/**
 * Paused assets worth asking about: each one this amount would buy if the
 * user included it, plus those already included. They are tried one at a
 * time, because the answer for one must not depend on the others. Before an
 * amount is typed, the ones below their target.
 */
export function onHoldRows(
  data: AllocationData,
  {
    amount,
    ignoreCash,
    included,
    reuseCash,
    maxOrders,
    enforceOrderLimit,
  }: PlanOptions,
): AllocationRow[] {
  return data.rows
    .filter((row) => {
      if (row.plan.pause === null || Number(row.targetWeight ?? 0) <= 0) {
        return false;
      }
      if (included.has(row.ticker)) return true;
      if (Number(amount) <= 0) return row.plan.status === "below";

      return buildContributionPlan(data, {
        amount,
        reuseCash,
        ignoreCash,
        maxOrders: enforceOrderLimit ? maxOrders : ALL_ORDERS,
        enforceOrderLimit,
        included: new Set([...included, row.ticker]),
      }).orders.some((order) => order.ticker === row.ticker);
    })
    .sort((a, b) => Number(a.plan.fill ?? 0) - Number(b.plan.fill ?? 0));
}

export function useContributionPlan(
  data: AllocationData | undefined,
  {
    amount,
    maxOrders,
    ignoreCash,
    included,
    reuseCash,
    enforceOrderLimit,
  }: PlanOptions,
): ContributionPlan | null {
  return useMemo(
    () =>
      data && Number(amount) > 0
        ? buildContributionPlan(data, {
            amount,
            reuseCash,
            maxOrders,
            enforceOrderLimit,
            ignoreCash,
            included,
          })
        : null,
    [
      data,
      amount,
      maxOrders,
      ignoreCash,
      included,
      reuseCash,
      enforceOrderLimit,
    ],
  );
}
