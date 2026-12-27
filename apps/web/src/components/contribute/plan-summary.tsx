import { Trans } from "@lingui/react/macro";
import { CASH_TICKER, type Currency } from "@portifolio-tracker/shared";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney, formatQuantity, formatWeight } from "@/lib/format";
import type { ContributionPlan } from "../../../../api/src/domain/contribution";
import type { AllocationData } from "./use-contribution-plan";

function Line({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/** Totals to move at each broker, and what the contribution changes. */
export function PlanSummary({
  plan,
  fx,
  displayCurrency,
  onStart,
}: {
  plan: ContributionPlan;
  fx: AllocationData["fx"];
  displayCurrency: Currency;
  onStart: () => void;
}) {
  const total = (currency: Currency) =>
    plan.orders
      .filter(
        (order) => order.currency === currency && order.ticker !== CASH_TICKER,
      )
      .reduce((sum, order) => sum + Number(order.amount), 0);
  const brazil = total("BRL");
  const abroad = total("USD");
  const cashOrder = plan.orders.find((order) => order.ticker === CASH_TICKER);
  const cash =
    Number(cashOrder?.amount ?? 0) +
    Number(plan.change) +
    Number(plan.undeployed);
  const rate = Number(fx.executionUsdBrlRate);
  const money = (value: number) =>
    formatMoney(value.toFixed(2), displayCurrency);

  return (
    <Card className="lg:sticky lg:top-20">
      <CardHeader>
        <CardTitle>
          <h2>
            <Trans id="contribute.summaryTitle">Summary</Trans>
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <dl className="space-y-2.5">
          {brazil > 0 ? (
            <Line label={<Trans id="contribute.toBrazil">In Brazil</Trans>}>
              {money(brazil)}
            </Line>
          ) : null}
          {abroad > 0 ? (
            <Line label={<Trans id="contribute.toAbroad">Abroad</Trans>}>
              {money(abroad)}
              {displayCurrency === "BRL" && rate > 0 ? (
                <span className="block text-xs font-normal text-muted-foreground">
                  ≈ {formatMoney((abroad / rate).toFixed(2), "USD")}
                </span>
              ) : null}
            </Line>
          ) : null}
          {cash > 0 ? (
            <Line label={<Trans id="contribute.toCash">Stays in cash</Trans>}>
              {money(cash)}
            </Line>
          ) : null}
        </dl>
        {plan.orders.length > 0 ? (
          <div className="border-t pt-4">
            <p className="text-muted-foreground">
              <Trans id="contribute.distanceLabel">
                Money in the wrong place
              </Trans>
            </p>
            <p className="mt-0.5 font-medium tabular-nums">
              {formatWeight(plan.distanceBefore)} →{" "}
              {formatWeight(plan.distanceAfter)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              <Trans id="contribute.distanceHintV5">
                Share of the portfolio that is not where your targets want it.
              </Trans>
            </p>
          </div>
        ) : null}
        {plan.orders.length > 0 ? (
          <div className="space-y-2 border-t pt-4">
            <Button type="button" className="w-full" onClick={onStart}>
              <Trans id="contribute.start">Use this plan</Trans>
            </Button>
            <p className="text-xs text-muted-foreground">
              <Trans id="contribute.startHint">
                Opens a checklist to record each purchase. Nothing is bought or
                saved until then.
              </Trans>
            </p>
          </div>
        ) : null}
        {abroad > 0 && displayCurrency === "BRL" && rate > 0 ? (
          <p className="border-t pt-4 text-xs text-muted-foreground tabular-nums">
            <Trans id="contribute.fxNote">
              Dollar at {formatQuantity(rate.toFixed(4))} with the usual spread
              and 1.1% IOF; the market rate is{" "}
              {formatQuantity(Number(fx.usdBrlRate).toFixed(4))}.
            </Trans>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
