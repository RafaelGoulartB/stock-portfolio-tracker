import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type AllocationRow,
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  type Currency,
} from "@portifolio-tracker/shared";
import { Wallet } from "lucide-react";
import { useState } from "react";
import { AssetLink } from "@/components/asset-link";
import { AssetLogo } from "@/components/asset-logo";
import { Button } from "@/components/ui/button";
import {
  formatMoney,
  formatPercentAxis,
  formatPreciseMoney,
  formatQuantity,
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
          <div className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-muted-foreground tabular-nums">
            <span>
              <Trans id="contribute.fill">
                {fillPercent(order.fillBefore)} of the target →{" "}
                {fillPercent(order.fillAfter)}
              </Trans>
            </span>
            {order.units !== null && row.marketPrice !== null ? (
              <span className="text-right">
                <Trans id="contribute.units">
                  {formatQuantity(order.units)} ×{" "}
                  {formatPreciseMoney(row.marketPrice, row.currency)}
                </Trans>
              </span>
            ) : isCash ? (
              <span className="text-right">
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
          </div>
          {row.quoteObservation ? (
            <p className="mt-0.5 text-right text-xs text-muted-foreground">
              <PriceSource quote={row.quoteObservation} />
            </p>
          ) : null}
          <div className="mt-2">
            <FillBar before={order.fillBefore} after={order.fillAfter} />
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
