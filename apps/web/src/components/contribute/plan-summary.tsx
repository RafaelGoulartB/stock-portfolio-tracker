import { Trans } from "@lingui/react/macro";
import type { Currency } from "@portifolio-tracker/shared";
import { type ReactNode, useId } from "react";
import { StockExposureDetails } from "@/components/allocation/stock-exposure";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney, formatQuantity, formatWeightPrecise } from "@/lib/format";
import {
  type ContributionPlan,
  purchaseFunding,
} from "../../../../api/src/domain/contribution";
import type { AllocationData } from "./use-contribution-plan";

function Line({
  label,
  children,
  mark,
}: {
  label: ReactNode;
  children: ReactNode;
  mark: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="flex items-center gap-2 text-muted-foreground">
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-sm ${mark}`}
        />
        {label}
      </dt>
      <dd className="text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/** Totals to move at each broker, and what the contribution changes. */
export function PlanSummary({
  plan,
  freshAmount,
  disabled,
  ignoreCash,
  fx,
  displayCurrency,
  onStart,
}: {
  plan: ContributionPlan;
  freshAmount: string;
  disabled: boolean;
  ignoreCash: boolean;
  fx: AllocationData["fx"];
  displayCurrency: Currency;
  onStart: () => void;
}) {
  const title = useId();
  const { brazil, abroad } = purchaseFunding(plan.orders, displayCurrency, fx);
  const cash = Number(plan.cashTotal);
  const canStart = plan.orders.length > 0 || (cash > 0 && !ignoreCash);
  const before =
    plan.distanceBefore === null
      ? null
      : formatWeightPrecise(plan.distanceBefore);
  const after =
    plan.distanceAfter === null
      ? null
      : formatWeightPrecise(plan.distanceAfter);
  const movesAway =
    before !== null &&
    after !== null &&
    before !== after &&
    Number(plan.distanceAfter) > Number(plan.distanceBefore);
  return (
    <Card
      role="region"
      aria-labelledby={title}
      // This sticky region can scroll independently on short laptop screens.
      tabIndex={0}
      className="scroll-mt-20 focus-visible:outline-2 focus-visible:outline-offset-2 lg:sticky lg:top-20 lg:max-h-[calc(100svh-6rem)] lg:overflow-y-auto"
    >
      <CardHeader>
        <CardTitle>
          <h2 id={title}>
            <Trans id="contribute.summaryTitle">Summary</Trans>
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {Number(plan.cashUsed) > 0 ? (
          <dl className="space-y-2 border-b pb-4">
            <div className="flex flex-wrap justify-between gap-1">
              <dt className="text-muted-foreground">
                <Trans id="contribute.fresh">New money</Trans>
              </dt>
              <dd className="font-medium tabular-nums">
                {formatMoney(freshAmount, displayCurrency)}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-1">
              <dt className="text-muted-foreground">
                <Trans id="contribute.existing">From existing cash</Trans>
              </dt>
              <dd className="font-medium tabular-nums">
                {formatMoney(plan.cashUsed, displayCurrency)}
              </dd>
            </div>
          </dl>
        ) : null}
        <div
          className="flex h-2 gap-px overflow-hidden rounded-full"
          aria-hidden="true"
        >
          {brazil ? (
            <span
              className="bg-primary"
              style={{ flex: Number(brazil.amount) }}
            />
          ) : null}
          {abroad ? (
            <span
              className="bg-chart-2"
              style={{ flex: Number(abroad.amount) }}
            />
          ) : null}
          {cash > 0 ? (
            <span className="bg-muted-foreground/50" style={{ flex: cash }} />
          ) : null}
        </div>
        <dl className="space-y-2.5">
          {brazil ? (
            <Line
              mark="bg-primary"
              label={<Trans id="contribute.toBrazil">In Brazil</Trans>}
            >
              {formatMoney(brazil.amount, displayCurrency)}
              {brazil.native ? (
                <span className="block text-xs font-normal text-muted-foreground">
                  ≈ {formatMoney(brazil.native, "BRL")}
                </span>
              ) : null}
            </Line>
          ) : null}
          {abroad ? (
            <Line
              mark="bg-chart-2"
              label={<Trans id="contribute.toAbroad">Abroad</Trans>}
            >
              {formatMoney(abroad.amount, displayCurrency)}
              {abroad.native ? (
                <span className="block text-xs font-normal text-muted-foreground">
                  ≈ {formatMoney(abroad.native, "USD")}
                </span>
              ) : null}
            </Line>
          ) : null}
          {cash > 0 ? (
            <Line
              mark="bg-muted-foreground/50"
              label={<Trans id="limit.cash">Added to cash</Trans>}
            >
              {formatMoney(plan.cashTotal, displayCurrency)}
            </Line>
          ) : null}
        </dl>
        {!ignoreCash &&
        (cash > 0 || Number(plan.cashUsed) > 0) &&
        plan.cashAfter !== null ? (
          <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-muted-foreground">
            <Trans id="reuse.left">Estimated cash after the plan</Trans>
            <span className="tabular-nums">
              {formatMoney(plan.cashAfter, displayCurrency)}
            </span>
          </p>
        ) : null}
        {ignoreCash && cash > 0 ? (
          <p className="text-xs text-muted-foreground">
            <Trans id="contribute.untrackedCash">
              This remainder counts as cash in the estimate. The checklist will
              leave it out as requested.
            </Trans>
          </p>
        ) : null}
        {plan.distanceAfter !== null ? (
          <div className="border-t pt-4">
            <p className="text-muted-foreground">
              <Trans id="contribute.drift">Distance from targets</Trans>
            </p>
            <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">
              {before ?? "—"} → {after}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              <Trans id="contribute.distanceHintV5">
                Share of the portfolio that is not where your targets want it.
              </Trans>
            </p>
            {movesAway ? (
              <p role="status" className="mt-2 text-sm text-caution">
                <Trans id="contribute.movesAway">
                  This plan increases the distance from your targets. Check the
                  amount left in cash, purchase limits and pauses before
                  continuing.
                </Trans>
              </p>
            ) : null}
          </div>
        ) : null}
        <StockExposureDetails stocks={plan.stocks} />
        {canStart ? (
          <div className="space-y-2 border-t pt-4">
            <Button
              type="button"
              className="w-full"
              onClick={onStart}
              disabled={disabled}
            >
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
        {abroad?.native && fx.executionUsdBrlRate && fx.usdBrlRate ? (
          <p className="border-t pt-4 text-xs text-muted-foreground tabular-nums">
            <Trans id="contribute.fxCost">
              Estimated exchange cost of{" "}
              {formatMoney(plan.fxCost, displayCurrency)} included. USD at{" "}
              {formatQuantity(fx.executionUsdBrlRate)} versus{" "}
              {formatQuantity(fx.usdBrlRate)} at spot. Confirm with your broker.
            </Trans>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
