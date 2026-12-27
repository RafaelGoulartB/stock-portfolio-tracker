import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { Stat, StatStrip } from "@/components/analysis/primitives";
import {
  formatMoney,
  formatQuantity,
  formatSignedPercent,
  formatTradeDate,
  pnlClassName,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { type PerformanceSummary, signedOrZero } from "./types";

export function SummaryStrip({
  summary,
  estimated,
  flatFx,
}: {
  summary: PerformanceSummary;
  estimated: boolean;
  flatFx: boolean;
}) {
  const { i18n } = useLingui();
  const currency = summary.displayCurrency;
  const asOf = formatTradeDate(summary.asOf);
  const cash = formatMoney(summary.cashValue, currency);
  const fixedIncome = formatMoney(summary.fixedIncomeValue, currency);

  const moneyReturn = estimated ? null : summary.moneyWeightedReturn;
  const meta = [
    i18n._(
      t({
        id: "performance.monthsCovered",
        message: plural(
          { count: summary.monthsWithReturn },
          { one: "# month with return", other: "# months with return" },
        ),
      }),
    ),
    summary.positiveMonths + summary.negativeMonths > 0
      ? `${summary.positiveMonths} ↑ · ${summary.negativeMonths} ↓`
      : null,
    summary.unquotedPositions > 0
      ? i18n._(
          t({
            id: "performance.atCostCount",
            message: plural(
              { count: summary.unquotedPositions },
              {
                one: "# asset carried at cost",
                other: "# assets carried at cost",
              },
            ),
          }),
        )
      : null,
    summary.usdBrlRate
      ? `1 USD = ${formatQuantity(summary.usdBrlRate)} BRL`
      : null,
    flatFx
      ? i18n._(
          t({
            id: "performance.flatRate",
            message: "A single manual exchange rate applies to every month-end",
          }),
        )
      : null,
    Number(summary.cashValue) !== 0
      ? i18n._(
          t({
            id: "performance.cashToday",
            message: `Cash (${cash}) is in today’s totals only. Cash movements alone do not show interest earned`,
          }),
        )
      : null,
    Number(summary.fixedIncomeValue) !== 0
      ? i18n._(
          t({
            id: "performance.fixedToday",
            message: `Fixed income (${fixedIncome}) is in today’s value only, with no monthly valuation history`,
          }),
        )
      : null,
  ].filter((entry): entry is string => entry != null);

  return (
    <StatStrip
      className="sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
      footer={meta.join(" · ")}
    >
      <Stat
        label={<Trans id="performance.portfolioValue">Portfolio value</Trans>}
        value={formatMoney(summary.currentValue, currency)}
        hint={<Trans id="performance.valuedAt">Valued at {asOf}.</Trans>}
      />
      <Stat
        label={
          <Trans id="performance.periodPrice">Price return in the period</Trans>
        }
        value={
          summary.cumulativeReturn == null
            ? "—"
            : formatSignedPercent(summary.cumulativeReturn)
        }
        valueClassName={
          summary.cumulativeReturn == null
            ? undefined
            : pnlClassName(summary.cumulativeReturn)
        }
        hint={
          <span className="flex flex-wrap gap-x-1.5">
            {summary.windowResult ? (
              <span
                className={cn(
                  "font-medium",
                  pnlClassName(summary.windowResult),
                )}
              >
                {signedOrZero(summary.windowResult, currency)}
              </span>
            ) : null}
            <span>
              {estimated ? (
                <Trans id="performance.estimatedPrice">
                  Includes estimates.
                </Trans>
              ) : summary.annualizedReturn == null ? (
                <Trans id="performance.timeWeighted">
                  Time-weighted, contributions removed.
                </Trans>
              ) : (
                <Trans id="performance.annualized">
                  {formatSignedPercent(summary.annualizedReturn)} per year.
                </Trans>
              )}
            </span>
          </span>
        }
      />
      <Stat
        label={
          <Trans id="performance.moneyWeightedReturn">
            Your money&apos;s return
          </Trans>
        }
        value={
          moneyReturn == null ? (
            "—"
          ) : (
            <Trans id="performance.perYearValue">
              {formatSignedPercent(moneyReturn)}/yr
            </Trans>
          )
        }
        valueClassName={
          moneyReturn == null ? undefined : pnlClassName(moneyReturn)
        }
        hint={
          estimated ? (
            <Trans id="performance.noExtrapolation">
              Annual rates hidden due to price gaps.
            </Trans>
          ) : moneyReturn == null ? (
            <Trans id="performance.xirrUnavailable">
              Needs six months of cash flows and a solution.
            </Trans>
          ) : (
            <Trans id="performance.moneyWeightedHint">
              XIRR: timing of each contribution included.
            </Trans>
          )
        }
      />
      <Stat
        label={<Trans id="performance.totalOpen">Open gain vs. cost</Trans>}
        value={signedOrZero(summary.unrealizedPnl, currency)}
        valueClassName={pnlClassName(summary.unrealizedPnl)}
        hint={
          summary.unrealizedPnlPercent == null ? (
            <Trans id="performance.overCost">Over the cost basis.</Trans>
          ) : (
            <span className={pnlClassName(summary.unrealizedPnl)}>
              {formatSignedPercent(summary.unrealizedPnlPercent)}
            </span>
          )
        }
      />
      <Stat
        label={
          <Trans id="performance.periodTrades">
            Net purchases in the period
          </Trans>
        }
        value={formatMoney(summary.netInvested, currency)}
        hint={
          <Trans id="performance.realizedInWindow">
            {signedOrZero(summary.realizedPnl, currency)} realized.
          </Trans>
        }
      />
      <Stat
        label={<Trans id="performance.maxDrawdown">Max drawdown</Trans>}
        value={
          summary.maxDrawdown == null
            ? "—"
            : formatSignedPercent(summary.maxDrawdown)
        }
        valueClassName={
          summary.maxDrawdown == null || Number(summary.maxDrawdown) === 0
            ? undefined
            : "text-loss"
        }
        hint={
          summary.worstMonth ? (
            <Trans id="performance.worstMonth">
              Worst month{" "}
              {formatSignedPercent(summary.worstMonth.returnPercent)}.
            </Trans>
          ) : (
            <Trans id="performance.periodOnly">In the selected period.</Trans>
          )
        }
      />
    </StatStrip>
  );
}
