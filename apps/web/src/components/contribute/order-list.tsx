import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type AllocationRow,
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  type Currency,
} from "@portifolio-tracker/shared";
import { ChevronDown, Wallet } from "lucide-react";
import { useState } from "react";
import { AssetClassLabel } from "@/components/asset-labels";
import { AssetLink } from "@/components/asset-link";
import { AssetLogo } from "@/components/asset-logo";
import { Button } from "@/components/ui/button";
import {
  formatMoney,
  formatPercentAxis,
  formatPreciseMoney,
  formatQuantity,
  formatWeightPrecise,
} from "@/lib/format";
import type {
  ContributionOrder,
  ContributionPlan,
} from "../../../../api/src/domain/contribution";
import { PriceSource } from "./price-check";

/** Cash stays visible regardless of how many purchases fit in the first batch. */
const FIRST_BATCH = CONTRIBUTION_POLICY.maxOrders;

export const fillPercent = (ratio: string) =>
  formatPercentAxis(Math.round(Number(ratio) * 100) / 100);

/** Solid is what is held, light is this order, the end of the bar is target. */
function FillBar({ before, after }: { before: string; after: string }) {
  const from = Math.min(100, Number(before) * 100);
  const to = Math.min(100, Number(after) * 100);

  return (
    <div
      className="relative h-1.5 overflow-hidden rounded-full bg-muted"
      aria-hidden="true"
    >
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-primary/30"
        style={{ width: `${Math.max(from, to)}%` }}
      />
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-primary"
        style={{ width: `${Math.min(from, to)}%` }}
      />
    </div>
  );
}

function OrderBreakdown({
  order,
  row,
  displayCurrency,
}: {
  order: ContributionOrder;
  row: AllocationRow;
  displayCurrency: Currency;
}) {
  const today = order.weightBefore
    ? formatWeightPrecise(order.weightBefore)
    : "—";
  const unassigned = formatWeightPrecise(order.weightAtDeposit);
  const after = formatWeightPrecise(order.weightAfter);
  const target = formatWeightPrecise(order.target);
  const isCash = row.ticker === CASH_TICKER;
  return (
    <details className="group mt-2 text-xs text-muted-foreground tabular-nums">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 rounded leading-5 focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
        <span className="sr-only">{row.ticker} </span>
        <span>
          <Trans id="orders.weight">Before allocation {unassigned}</Trans>{" "}
          <span className="font-medium text-foreground">→ {after}</span>
        </span>
        <span className="flex flex-auto items-center justify-between gap-2">
          <span>
            <Trans id="orders.target">Target {target}</Trans>
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Trans id="orders.explain">Why?</Trans>
            <ChevronDown
              className="size-3.5 group-open:rotate-180"
              aria-hidden="true"
            />
          </span>
        </span>
      </summary>
      <div className="mt-1.5 space-y-2 rounded-lg bg-muted/60 p-3 leading-5">
        {order.weightBefore !== null ? (
          <p>
            <Trans id="orders.dilution">
              Today this holding is {today} of the portfolio. The deposit
              increases the total. Before you assign it, the same holding is{" "}
              {unassigned}.
            </Trans>
          </p>
        ) : (
          <p>
            <Trans id="orders.empty">
              Your first contribution starts from an empty portfolio.
            </Trans>
          </p>
        )}
        {isCash ? (
          <p>
            <Trans id="orders.cash">
              {formatMoney(order.amount, displayCurrency)} goes toward the cash
              target. The final weight of {after} also includes money left over
              from limits and rounding.
            </Trans>
          </p>
        ) : (
          <>
            <dl className="space-y-1">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2">
                <dt>
                  <Trans id="orders.room">Room up to the asset target</Trans>
                </dt>
                <dd className="font-medium text-foreground">
                  {formatMoney(order.assetRoom, displayCurrency)}
                </dd>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2">
                <dt>
                  <Trans id="orders.classCeiling">
                    Room up to the class target
                  </Trans>{" "}
                  · <AssetClassLabel assetClass={row.assetClass} />
                </dt>
                <dd className="font-medium text-foreground">
                  {formatMoney(order.classRoom, displayCurrency)}
                </dd>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2">
                <dt>
                  <Trans id="orders.spent">All purchases in this class</Trans>
                </dt>
                <dd className="font-medium text-foreground">
                  {formatMoney(order.classSpent, displayCurrency)}
                </dd>
              </div>
            </dl>
            <p>
              <Trans id="orders.priorityRule">
                The plan first funds holdings furthest below their targets
                within both limits. The final weight accounts for estimated
                exchange costs.
              </Trans>
            </p>
          </>
        )}
      </div>
    </details>
  );
}

function OrderRow({
  order,
  row,
  displayCurrency,
  cashTotal,
}: {
  cashTotal: string;
  order: ContributionOrder;
  row: AllocationRow;
  displayCurrency: Currency;
}) {
  const isCash = row.ticker === CASH_TICKER;

  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        {isCash ? (
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-background">
            <Wallet
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
          </span>
        ) : (
          <AssetLogo
            ticker={row.ticker}
            assetClass={row.assetClass}
            currency={row.currency}
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            {isCash ? (
              <span className="font-medium">
                <Trans id="assetClass.cash">Cash</Trans>
              </span>
            ) : (
              <span className="flex flex-wrap items-center gap-x-2">
                <AssetLink ticker={row.ticker} className="font-medium" />
                {row.plan.pause ? (
                  <span className="text-xs text-caution">
                    <Trans id="contribute.exceptionTag">
                      One-time exception
                    </Trans>
                  </span>
                ) : null}
              </span>
            )}
            <span className="font-medium tabular-nums">
              {formatMoney(isCash ? cashTotal : order.amount, displayCurrency)}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
            {order.units !== null && row.marketPrice !== null ? (
              <span>
                <Trans id="contribute.units">
                  {formatQuantity(order.units)} ×{" "}
                  {formatPreciseMoney(row.marketPrice, row.currency)}
                </Trans>
              </span>
            ) : isCash ? (
              <span>
                {cashTotal !== order.amount ? (
                  <Trans id="contribute.cashDetail">
                    {formatMoney(order.amount, displayCurrency)} for the target,
                    plus the remainder
                  </Trans>
                ) : (
                  <Trans id="contribute.cashHint">
                    Balance or daily-liquidity fixed income
                  </Trans>
                )}
              </span>
            ) : null}
            {row.quoteObservation ? (
              <PriceSource quote={row.quoteObservation} />
            ) : null}
          </div>
          <OrderBreakdown
            order={order}
            row={row}
            displayCurrency={displayCurrency}
          />
          <div className="mt-2">
            <FillBar before={order.fillAtDeposit} after={order.fillAfter} />
          </div>
        </div>
      </div>
    </li>
  );
}

/** The orders of a plan, largest first; cash is one of them. */
export function OrderList({
  plan,
  rowByTicker,
  displayCurrency,
}: {
  plan: ContributionPlan;
  rowByTicker: ReadonlyMap<string, AllocationRow>;
  displayCurrency: Currency;
}) {
  const { i18n } = useLingui();
  const [expanded, setExpanded] = useState(false);
  const first = new Set(
    plan.orders
      .filter((order) => order.ticker !== CASH_TICKER)
      .slice(0, FIRST_BATCH),
  );
  const collapsed = plan.orders.filter(
    (order) => order.ticker === CASH_TICKER || first.has(order),
  );
  const shown = expanded ? plan.orders : collapsed;
  const hidden = plan.orders.length - shown.length;

  return (
    <>
      <ul className="divide-y">
        {shown.map((order) => {
          const row = rowByTicker.get(order.ticker);

          return row ? (
            <OrderRow
              key={order.ticker}
              order={order}
              cashTotal={plan.cashTotal}
              row={row}
              displayCurrency={displayCurrency}
            />
          ) : null;
        })}
      </ul>
      {hidden > 0 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4 w-full"
          onClick={() => setExpanded(true)}
        >
          {i18n._(
            t({
              id: "contribute.showAll",
              message: plural(
                { count: hidden },
                { one: "Show # more order", other: "Show # more orders" },
              ),
            }),
          )}
        </Button>
      ) : expanded && plan.orders.length > collapsed.length ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4 w-full"
          onClick={() => setExpanded(false)}
        >
          <Trans id="contribute.fewer">Show fewer orders</Trans>
        </Button>
      ) : null}
    </>
  );
}
