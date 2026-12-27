import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type { AllocationSummary } from "@portifolio-tracker/shared";
import { Link } from "@tanstack/react-router";
import { Stat, StatStrip } from "@/components/analysis/primitives";
import type { DailyData } from "@/components/daily/types";
import { durationLabel, type GoalOverview } from "@/components/goals/types";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatMoney,
  formatSignedMoney,
  formatSignedPercentPrecise,
  formatWeight,
  pnlClassName,
} from "@/lib/format";

function Unavailable() {
  return (
    <span className="text-sm font-normal text-muted-foreground">
      <Trans id="overview.unavailable">Unavailable</Trans>
    </span>
  );
}

/** Four numbers that open the day: size, today, what it pays and the goal. */
export function HeadlineStrip({
  summary,
  daily,
  dailyFailed,
  income,
  incomeFailed,
  goals,
  goalsFailed,
}: {
  summary: AllocationSummary;
  daily: DailyData | undefined;
  dailyFailed: boolean;
  income: { monthlyAverage: string } | undefined;
  incomeFailed: boolean;
  goals: GoalOverview | undefined;
  goalsFailed: boolean;
}) {
  const { i18n } = useLingui();
  const currency = summary.displayCurrency;
  const change = daily?.summary.dailyChange ?? null;
  const changePercent = daily?.summary.dailyChangePercent ?? null;
  const projection = goals?.projection ?? null;
  const base = projection?.scenarios.find((entry) => entry.scenario === "base");
  const progress = projection
    ? Math.min(1, Math.max(0, Number(projection.progress)))
    : 0;

  return (
    <StatStrip className="sm:grid-cols-2 lg:grid-cols-4">
      <Stat
        label={<Trans id="overview.total">Portfolio value</Trans>}
        value={formatMoney(summary.totalMarketValue, currency)}
        valueClassName="text-2xl"
        hint={
          <Trans id="overview.totalHint">
            {summary.investedAssets} assets, cash included
          </Trans>
        }
      />
      <Stat
        label={<Trans id="overview.today">Today</Trans>}
        value={
          daily ? (
            change === null ? (
              <Unavailable />
            ) : (
              formatSignedMoney(change, currency)
            )
          ) : dailyFailed ? (
            <Unavailable />
          ) : (
            <Skeleton className="h-7 w-28" />
          )
        }
        valueClassName={change === null ? undefined : pnlClassName(change)}
        hint={
          changePercent === null ? null : (
            <Trans id="overview.todayHint">
              {formatSignedPercentPrecise(changePercent)} since the previous
              close
            </Trans>
          )
        }
      />
      <Stat
        label={<Trans id="overview.income">Passive income</Trans>}
        value={
          income ? (
            <Trans id="overview.incomeValue">
              {formatMoney(income.monthlyAverage, currency)} a month
            </Trans>
          ) : incomeFailed ? (
            <Unavailable />
          ) : (
            <Skeleton className="h-7 w-28" />
          )
        }
        hint={
          income ? (
            <Trans id="overview.incomeHint">
              Estimated dividends, average of the last 12 months
            </Trans>
          ) : null
        }
      />
      <Stat
        label={<Trans id="overview.goal">Goal</Trans>}
        value={
          goals ? (
            projection ? (
              formatWeight(projection.progress)
            ) : (
              <Link
                to="/goals"
                className="text-base font-medium underline underline-offset-4"
              >
                <Trans id="overview.goalSet">Set a goal</Trans>
              </Link>
            )
          ) : goalsFailed ? (
            <Unavailable />
          ) : (
            <Skeleton className="h-7 w-20" />
          )
        }
        hint={
          projection ? (
            base?.monthsToTarget != null ? (
              <Trans id="overview.goalEta">
                {durationLabel(base.monthsToTarget, i18n)} left in the base
                scenario
              </Trans>
            ) : (
              <Trans id="overview.goalFar">
                Not reached with the current plan
              </Trans>
            )
          ) : goals ? (
            <Trans id="overview.goalNone">
              Income or value you want to reach
            </Trans>
          ) : null
        }
      >
        {projection ? (
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-label={i18n._(
              t({ id: "goals.progressLabel", message: "Progress to the goal" }),
            )}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
        ) : null}
      </Stat>
    </StatStrip>
  );
}
