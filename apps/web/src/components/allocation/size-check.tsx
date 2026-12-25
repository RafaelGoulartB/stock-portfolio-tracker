import { Trans } from "@lingui/react/macro";
import type { AllocationRow, Currency } from "@portifolio-tracker/shared";
import {
  BR_STOCK_SALE_EXEMPTION_BRL,
  CASH_TICKER,
  CONTRIBUTION_POLICY,
  tradesInWholeUnits,
} from "@portifolio-tracker/shared";
import { Scale } from "lucide-react";
import { useMemo } from "react";
import { AssetLink } from "@/components/asset-link";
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
import { formatMoney, formatPercentAxis, formatQuantity } from "@/lib/format";
import { planTrims } from "../../../../api/src/domain/sell-plan";

const percent = (ratio: string) =>
  formatPercentAxis(Math.round(Number(ratio) * 100) / 100);

/**
 * Positions far above their target and what bringing them back would take.
 * Information, never advice: the simulations disagreed on whether trimming
 * pays, so the dialog only makes the size and the tax visible. The button
 * exists only while there is something to show.
 */
export function SizeCheckButton({
  rows,
  displayCurrency,
  usdBrlRate,
  soldThisMonthBrl,
}: {
  rows: AllocationRow[];
  displayCurrency: Currency;
  usdBrlRate: string | null;
  soldThisMonthBrl: string;
}) {
  const plan = useMemo(() => {
    const held = rows.filter(
      (row) => row.hasPosition && row.ticker !== CASH_TICKER,
    );

    return planTrims({
      rows: held.map((row) => ({
        ticker: row.ticker,
        assetClass: row.assetClass,
        currency: row.currency,
        quantity: row.quantity,
        marketValue: row.marketValue,
        marketPrice: row.marketPrice,
        unrealizedPnl: row.unrealizedPnl,
        target: row.plan.target,
        fill: row.plan.fill,
        wholeUnits: tradesInWholeUnits(row.assetClass, row.currency),
      })),
      investedValue: held
        .reduce((sum, row) => sum + Number(row.marketValue ?? 0), 0)
        .toFixed(2),
      displayCurrency,
      usdBrlRate,
      soldThisMonthBrl,
    });
  }, [rows, displayCurrency, usdBrlRate, soldThisMonthBrl]);
  const oversized = rows.filter((row) => row.plan.status === "oversized");

  if (oversized.length === 0) return null;

  const limit = formatMoney(BR_STOCK_SALE_EXEMPTION_BRL, "BRL");
  const above = formatQuantity(CONTRIBUTION_POLICY.trimAbove);
  const back = formatQuantity(CONTRIBUTION_POLICY.trimTo);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Scale aria-hidden="true" />
          <Trans id="sizeCheck.open">Oversized</Trans>
          <Badge variant="secondary" className="tabular-nums">
            {oversized.length}
          </Badge>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <DialogTitleIcon>
              <Scale aria-hidden="true" />
            </DialogTitleIcon>
            <Trans id="sizeCheck.title">Positions far above the plan</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans id="sizeCheck.description">
              These hold more than {above} times their target. One bad surprise
              here weighs more than you planned. Selling is optional: it lowers
              that risk, and it also cuts what has been going up.
            </Trans>
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y">
          {plan.trims.map((trim) => (
            <li
              key={trim.ticker}
              className="flex items-start justify-between gap-4 py-3 text-sm first:pt-0"
            >
              <div>
                <AssetLink ticker={trim.ticker} className="font-medium" />
                <p className="text-xs text-muted-foreground tabular-nums">
                  <Trans id="sizeCheck.fill">
                    {percent(trim.fillBefore)} of the target, back to{" "}
                    {percent(trim.fillAfter)}
                  </Trans>
                </p>
              </div>
              <div className="text-right tabular-nums">
                <p>
                  <Trans id="sizeCheck.units">
                    {formatQuantity(trim.units)} units ·{" "}
                    {formatMoney(trim.amount, displayCurrency)}
                  </Trans>
                </p>
                <p className="text-xs text-muted-foreground">
                  {trim.tax === "exempt" ? (
                    trim.partial ? (
                      <Trans id="sizeCheck.exemptPartial">
                        No income tax; the rest waits for next month
                      </Trans>
                    ) : (
                      <Trans id="sizeCheck.exempt">No income tax</Trans>
                    )
                  ) : trim.tax === "no-gain" ? (
                    <Trans id="sizeCheck.noGain">
                      At a loss: no gain to tax
                    </Trans>
                  ) : (
                    <Trans id="sizeCheck.taxed">Gain is taxed</Trans>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          <Trans id="sizeCheck.note">
            The amounts bring each position back to {back} times its target.
            Sales of Brazilian shares are free of income tax up to {limit} a
            month across all your brokers; passing it by one cent taxes the
            whole month. Units, BDRs, funds and foreign assets do not count.
          </Trans>
        </p>
      </DialogContent>
    </Dialog>
  );
}
