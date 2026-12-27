import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  unitPlaces,
} from "@portifolio-tracker/shared";
import { Link } from "@tanstack/react-router";
import { Scale } from "lucide-react";
import { useState } from "react";
import { AssetLink } from "@/components/asset-link";
import type { AllocationData } from "@/components/contribute/use-contribution-plan";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTitleIcon,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import {
  formatMoney,
  formatQuantity,
  formatWeight,
  formatWeightPrecise,
} from "@/lib/format";
import { formatMoneyInput, parseMoneyInput } from "@/lib/numeric-input";
import { planTrims } from "../../../../api/src/domain/sell-plan";

export function SizeCheckButton({ data }: { data: AllocationData }) {
  const held = data.rows.filter(
    (row) => row.hasPosition && row.ticker !== CASH_TICKER,
  );
  const count = held.filter((row) => row.plan.status === "oversized").length;
  if (!count || held.some((row) => row.marketValue === null)) return null;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Scale aria-hidden="true" />
          <Trans id="sizeCheck.concentration">Check concentration</Trans>
          <Badge variant="secondary" className="tabular-nums">
            {count}
          </Badge>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
        <SizeComparison data={data} />
      </DialogContent>
    </Dialog>
  );
}

function SizeComparison({ data }: { data: AllocationData }) {
  const { i18n } = useLingui();
  const { displayCurrency, totalMarketValue } = data.summary;
  const goals = trpc.goals.overview.useQuery(usePortfolioQueryInput());
  const [monthly, setMonthly] = useState<string | null>(null);
  const planned = goals.isError ? null : goals.data?.plannedMonthlyContribution;
  const text =
    monthly ?? (planned ? formatMoneyInput(planned, i18n.locale) : "");
  const amount = parseMoneyInput(text, displayCurrency);
  const invalid =
    text !== "" && (!amount || !/^\d{1,14}(\.\d{1,2})?$/.test(amount));
  const plan = planTrims({
    rows: data.rows
      .filter((row) => row.hasPosition && row.ticker !== CASH_TICKER)
      .map((row) => ({
        ticker: row.ticker,
        assetClass: row.assetClass,
        currency: row.currency,
        quantity: row.quantity,
        marketValue: row.marketValue,
        marketPrice: row.marketPrice,
        unrealizedPnl: row.unrealizedPnl,
        target: row.plan.target,
        fill: row.plan.fill,
        unitPlaces: unitPlaces(row.assetClass, row.currency),
      })),
    portfolioValue: totalMarketValue,
    monthlyContribution: invalid ? null : amount,
    displayCurrency,
    usdBrlRate: data.fx.usdBrlRate,
    soldThisMonthBrl: data.sales.exemptSoldThisMonthBrl,
  });
  const above = formatQuantity(CONTRIBUTION_POLICY.trimAbove);
  const back = formatQuantity(CONTRIBUTION_POLICY.trimTo);
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-3">
          <DialogTitleIcon>
            <Scale aria-hidden="true" />
          </DialogTitleIcon>
          <Trans id="sizeCheck.title">Positions far above the plan</Trans>
        </DialogTitle>
        <DialogDescription>
          <Trans id="sizeCheck.compare">
            These positions exceed {above} times their target. Compare two ways
            to approach {back} times the target. Consider the risk of waiting as
            well as the cost of selling.
          </Trans>
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <h3 className="font-semibold">
          <Trans id="sizeCheck.hold">With new money, without selling</Trans>
        </h3>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="size-monthly">
            <Trans id="sizeCheck.monthly">
              Monthly deposit in {displayCurrency}
            </Trans>
          </Label>
          <Input
            id="size-monthly"
            className="w-36 tabular-nums"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={invalid}
            value={text}
            onChange={(e) => setMonthly(e.target.value)}
          />
        </div>
        {invalid ? (
          <p role="alert" className="text-xs text-destructive">
            <Trans id="scenario.invalidBudget">
              Use zero or a positive amount with up to two decimals.
            </Trans>
          </p>
        ) : null}
        <ul
          className="divide-y rounded-lg border bg-muted/25 px-3"
          aria-live="polite"
        >
          {plan.withoutSales.map((entry) => (
            <li
              key={entry.ticker}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm"
            >
              <div>
                <AssetLink ticker={entry.ticker} className="font-medium" />
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatWeightPrecise(entry.weight)} →{" "}
                  {formatWeightPrecise(entry.destination)}
                </p>
              </div>
              <div className="tabular-nums sm:text-right">
                <p className="font-medium">
                  <Trans id="sizeCheck.outside">
                    {formatMoney(entry.amount, displayCurrency)} in other assets
                  </Trans>
                </p>
                {entry.months ? (
                  <p className="text-xs text-muted-foreground">
                    <Trans id="sizeCheck.deposits">
                      Monthly deposits needed · {formatQuantity(entry.months)}
                    </Trans>
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          <Trans id="sizeCheck.static">
            Assumes unchanged prices, FX and targets, with all new money
            invested elsewhere and no costs. The same deposit can dilute several
            positions. Do not add the amounts.
          </Trans>
        </p>
        <Button asChild variant="outline" size="sm">
          <Link to="/contribute">
            <Trans id="allocation.contribute">Plan contribution</Trans>
          </Link>
        </Button>
      </div>
      <details className="border-t pt-4">
        <summary className="cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-ring">
          <Trans id="sizeCheck.sale">Compare a partial sale</Trans>
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          <Trans id="sizeCheck.saleHint">
            Assumes proceeds stay invested. Gross estimates use recorded sales
            and tradable units. Check costs, taxes and activity at other brokers
            before deciding.
          </Trans>
        </p>
        {!plan.trims.length ? (
          <p className="mt-3 text-sm">
            <Trans id="sizeCheck.noSale">
              No sale fits the unit and monthly limits used in this simulation.
            </Trans>
          </p>
        ) : null}
        <ul className="divide-y">
          {plan.trims.map((trim) => (
            <li
              key={trim.ticker}
              className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm"
            >
              <div>
                <AssetLink ticker={trim.ticker} className="font-medium" />
                <p className="text-xs text-muted-foreground tabular-nums">
                  <Trans id="sizeCheck.saleFill">
                    Target fill from {formatWeight(trim.fillBefore)} to{" "}
                    {formatWeight(trim.fillAfter)}
                  </Trans>
                </p>
              </div>
              <div className="tabular-nums sm:text-right">
                <p>
                  <Trans id="sizeCheck.units">
                    {formatQuantity(trim.units)} units ·{" "}
                    {formatMoney(trim.amount, displayCurrency)}
                  </Trans>
                </p>
                <p className="text-xs text-muted-foreground">
                  {trim.partial ? (
                    <Trans id="sizeCheck.partial">
                      Limited by recorded monthly sales
                    </Trans>
                  ) : trim.tax === "exempt" ? (
                    <Trans id="sizeCheck.estimate">
                      Within the modeled exemption limit
                    </Trans>
                  ) : trim.tax === "no-gain" ? (
                    <Trans id="sizeCheck.noPositive">
                      No positive open result
                    </Trans>
                  ) : (
                    <Trans id="sizeCheck.reviewTax">
                      Check tax on any gain
                    </Trans>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
