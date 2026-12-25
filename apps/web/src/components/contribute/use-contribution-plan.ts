import {
  type AllocationRow,
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  unitPlaces,
} from "@portifolio-tracker/shared";
import { useMemo } from "react";
import type { RouterOutputs } from "@/lib/api";
import {
  type ContributionPlan,
  planContribution,
} from "../../../../api/src/domain/contribution";
import {
  add,
  div,
  formatDecimal,
  mul,
  sub,
  toDecimal,
  ZERO,
} from "../../../../api/src/lib/decimal";

export type AllocationData = RouterOutputs["allocation"]["list"];

/** A cheque large enough to never be limited by the number of orders. */
export const ALL_ORDERS = 500;

export type PlanOptions = {
  /** Plain decimal in the display currency. */
  amount: string;
  maxOrders: number;
  /** Largest share of the cheque that refills the reserve. */
  reserveShare: string;
  /** Assets on hold that this contribution includes anyway. */
  included: ReadonlySet<string>;
};

/** The reserve goal once this cheque is part of the portfolio. */
function goalAfter(data: AllocationData, amount: string): string | null {
  if (data.reserve === null) return null;
  if (data.reserve.kind === "amount") return data.reserve.goal;

  return formatDecimal(
    mul(
      add(toDecimal(data.summary.totalMarketValue), toDecimal(amount)),
      toDecimal(data.reserve.share),
    ),
    2,
  );
}

/** Smallest worthwhile order in the display currency. */
function minOrder(data: AllocationData): string {
  const brl = CONTRIBUTION_POLICY.minOrderBrl;

  return data.summary.displayCurrency === "BRL" || data.fx.usdBrlRate === null
    ? brl
    : formatDecimal(div(toDecimal(brl), toDecimal(data.fx.usdBrlRate)), 2);
}

export function buildContributionPlan(
  data: AllocationData,
  options: PlanOptions,
): ContributionPlan {
  const cash = data.rows.find((row) => row.ticker === CASH_TICKER);

  return planContribution({
    assets: data.rows
      .filter((row: AllocationRow) => row.ticker !== CASH_TICKER)
      .map((row) => ({
        ticker: row.ticker,
        currency: row.currency,
        targetWeight: row.targetWeight,
        marketValue: row.hasPosition ? row.marketValue : "0",
        executionPrice: row.executionPrice,
        executionFxApplied: row.executionFxApplied,
        unitPlaces: unitPlaces(row.assetClass, row.currency),
        byValue: row.assetClass === "fixed_income",
        paused: row.plan.pause !== null && !options.included.has(row.ticker),
      })),
    amount: options.amount,
    cash: cash?.marketValue ?? "0",
    reserveGoal: goalAfter(data, options.amount),
    reserveShare: options.reserveShare,
    maxOrders: options.maxOrders,
    minOrder: minOrder(data),
  });
}

/**
 * What the reserve will miss once this cheque is part of the portfolio: a
 * percentage goal grows with it, so it can be short tomorrow and not today.
 */
export function reserveMissing(data: AllocationData, amount: string): string {
  const goal = goalAfter(data, amount);
  if (goal === null) return "0.00";
  const cash = data.rows.find((row) => row.ticker === CASH_TICKER);
  const missing = sub(toDecimal(goal), toDecimal(cash?.marketValue ?? "0"));

  return missing > ZERO ? formatDecimal(missing, 2) : "0.00";
}

/**
 * Paused assets worth asking about: each one this amount would buy if the
 * user included it, plus those already included. They are tried one at a
 * time, because the answer for one must not depend on the others. Before an
 * amount is typed, the ones below their target.
 */
export function onHoldRows(
  data: AllocationData,
  { amount, reserveShare, included }: PlanOptions,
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
        reserveShare,
        maxOrders: ALL_ORDERS,
        included: new Set([...included, row.ticker]),
      }).orders.some((order) => order.ticker === row.ticker);
    })
    .sort((a, b) => Number(a.plan.fill ?? 0) - Number(b.plan.fill ?? 0));
}

export function useContributionPlan(
  data: AllocationData | undefined,
  { amount, maxOrders, reserveShare, included }: PlanOptions,
): ContributionPlan | null {
  return useMemo(
    () =>
      data && Number(amount) > 0
        ? buildContributionPlan(data, {
            amount,
            maxOrders,
            reserveShare,
            included,
          })
        : null,
    [data, amount, maxOrders, reserveShare, included],
  );
}
