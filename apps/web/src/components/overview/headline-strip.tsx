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

/** The current month is the usual horizon. Daily quotes are optional. */
export function HeadlineStrip({
  summary,
  partialBook,
  partialIncome,
  showDaily,
  daily,
  dailyFailed,
  income,
  incomeFailed,
  goals,
  goalsFailed,
}: {
  summary: AllocationSummary;
  partialBook: boolean;
  partialIncome: boolean;
  showDaily: boolean;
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
  const history = goals?.contributions;
  const planned = goals?.plannedMonthlyContribution;
  const net = goals?.budget ? goals.budget.amount : history?.currentMonth;
  const monthComplete =
    history &&
    net !== null &&
    net !== undefined &&
    !history.currentMonthIncomplete &&
    !goalsFailed;
  const projection = partialBook ? null : (goals?.projection ?? null);
  const base = projection?.scenarios.find((entry) => entry.scenario === "base");
  const progress = projection
    ? Math.min(1, Math.max(0, Number(projection.progress)))
    : 0;

  return (
    <StatStrip className="min-[350px]:grid-cols-2 lg:grid-cols-4 max-sm:[&>div]:px-3 max-sm:[&>div]:py-3 [&_p.truncate]:whitespace-normal [&_p.truncate]:wrap-anywhere max-sm:[&_p.truncate]:text-base">
      <Stat
        label={<Trans id="overview.total">Portfolio value</Trans>}
        value={formatMoney(summary.totalMarketValue, currency)}
        valueClassName="text-2xl"
        hint={
          partialBook ? (
            <Trans id="overview.incompleteBook">
              Partial value. Some holdings have no price.
            </Trans>
          ) : (
            <Trans id="overview.totalHint">
              {summary.investedAssets} assets, cash included
            </Trans>
          )
        }
      />
      {showDaily ? (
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
      ) : (
        <Stat
          label={
            <Trans id="overview.netMonth">Net contribution this month</Trans>
          }
          value={
            monthComplete ? (
              formatMoney(net, currency)
            ) : goalsFailed ||
              history?.currentMonthIncomplete ||
              net === null ? (
              <Unavailable />
            ) : (
              <Skeleton className="h-7 w-28" />
            )
          }
          hint={
            monthComplete ? (
              <Link to="/goals" className="underline-offset-4 hover:underline">
                {planned && Number(planned) > 0 ? (
                  <Trans id="overview.planOf">
                    Monthly plan of {formatMoney(planned, currency)}
                  </Trans>
                ) : (
                  <Trans id="overview.netMethod">
                    Net purchases and recorded cash flows
                  </Trans>
                )}
                {history.adjustments.some(
                  (item) => item.month === history.currentMonthKey,
                ) ? (
                  <span className="mt-1 block">
                    <Trans id="statement.adjusted">
                      Includes a statement adjustment
                    </Trans>
                  </span>
                ) : null}
                {goals?.goal &&
                goals.goal.currency !== currency &&
                goals.budget?.nativeAmount ? (
                  <span className="mt-1 block">
                    <Trans id="overview.goalCurrency">
                      {formatMoney(
                        goals.budget.nativeAmount,
                        goals.goal.currency,
                      )}{" "}
                      in the plan currency
                    </Trans>
                  </span>
                ) : null}
                {history.currentMonthEstimated || goals?.budget?.estimated ? (
                  <span className="mt-1 block">
                    <Trans id="contribute.estimatedRate">
                      Some entries this month use today’s exchange rate.
                    </Trans>
                  </span>
                ) : null}
              </Link>
            ) : null
          }
        >
          {monthComplete && planned && Number(planned) > 0 ? (
            <progress
              className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-muted accent-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
              max={Number(planned)}
              value={Math.min(Number(planned), Math.max(0, Number(net)))}
              aria-label={i18n._(
                t({
                  id: "overview.monthProgress",
                  message: "Monthly contribution progress",
                }),
              )}
            />
          ) : null}
        </Stat>
      )}
      <Stat
        label={<Trans id="overview.income">Passive income</Trans>}
        value={
          partialIncome && Number(income?.monthlyAverage ?? 0) === 0 ? (
            <Unavailable />
          ) : income ? (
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
          partialIncome ? (
            <Link className="underline underline-offset-4" to="/dividends">
              <Trans id="overview.partialIncome">
                Incomplete dividend data
              </Trans>
            </Link>
          ) : income ? (
            <Trans id="overview.incomeHint">
              Estimated dividends, average of the last 12 months
            </Trans>
          ) : null
        }
      />
      <Stat
        label={<Trans id="overview.goal">Goal</Trans>}
        value={
          goals?.goal && !projection ? (
            <Unavailable />
          ) : goals ? (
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
          goals?.goal && !projection ? (
            <Link to="/goals" className="underline-offset-4 hover:underline">
              <Trans id="overview.reviewGoal">Check the goal and prices</Trans>
            </Link>
          ) : projection ? (
            base?.monthsToTarget === 0 ? (
              base.onTrack === false ? (
                <Link
                  to="/goals"
                  className="text-caution underline underline-offset-4"
                >
                  <Trans id="overview.belowAtDeadline">
                    Reached today, below target at the deadline
                  </Trans>
                </Link>
              ) : (
                <Trans id="goals.reached">Reached today</Trans>
              )
            ) : base?.monthsToTarget != null ? (
              <Trans id="overview.goalEta">
                {durationLabel(base.monthsToTarget, i18n)} left in the base
                scenario
              </Trans>
            ) : (
              <Trans id="overview.goalFar">
                Not reached in 60 years in the base scenario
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
