import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { CircleAlert, CircleCheck } from "lucide-react";
import { Stat, StatStrip } from "@/components/analysis/primitives";
import { formatMoney, formatPercentAxis, formatWeight } from "@/lib/format";
import { durationLabel, type GoalOverview, monthKeyLabel } from "./types";

/** The goal, how far today's value is from it, and when it is reached. */
export function GoalSummary({ overview }: { overview: GoalOverview }) {
  const { i18n } = useLingui();
  const projection = overview.projection;
  const goal = overview.goal;

  if (!goal) return null;
  if (!projection) {
    return (
      <p
        role="status"
        className="rounded-xl border p-4 text-sm text-muted-foreground"
      >
        {overview.unquotedPositions > 0 ? (
          <Trans id="goals.incomplete">
            Some holdings have no price. Complete the quotes to see progress and
            projections. Your contribution history is still available.
          </Trans>
        ) : (
          <Trans id="goals.tooSmall">
            The goal rounds to zero in this currency. Change the display
            currency or review the target.
          </Trans>
        )}
      </p>
    );
  }

  const currency = overview.displayCurrency;
  const progress = Math.min(1, Math.max(0, Number(projection.progress)));
  const withdrawal = formatPercentAxis(Number(goal.withdrawalRate));
  const income = formatMoney(projection.targetMonthlyWithdrawal, currency);
  const base = projection.scenarios.find((entry) => entry.scenario === "base");
  const baseReturn = base ? formatPercentAxis(Number(base.annualReturn)) : "";
  const targetMonth = goal.targetMonth
    ? monthKeyLabel(goal.targetMonth, i18n.locale)
    : null;

  return (
    <StatStrip className="sm:grid-cols-2 xl:grid-cols-4">
      <Stat
        label={<Trans id="goals.target">Goal</Trans>}
        value={formatMoney(projection.targetValue, currency)}
        hint={
          <Trans id="goals.targetHint">
            {income} per month at an initial annual withdrawal of {withdrawal}.
          </Trans>
        }
      />
      <Stat
        label={<Trans id="goals.today">Portfolio today</Trans>}
        value={formatMoney(overview.currentValue, currency)}
        hint={
          <Trans id="goals.progressHint">
            {formatWeight(projection.progress)} of the goal.
          </Trans>
        }
      >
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
      </Stat>
      <Stat
        label={
          <Trans id="goals.incomeToday">Hypothetical withdrawal today</Trans>
        }
        value={
          <Trans id="goals.perMonthValue">
            {formatMoney(projection.currentMonthlyWithdrawal, currency)}/mo
          </Trans>
        }
        hint={
          <Trans id="goals.incomeTodayHint">
            At {withdrawal} a year. Actual income and future returns may differ.
          </Trans>
        }
      />
      <Stat
        label={<Trans id="goals.baseReach">Base scenario</Trans>}
        value={
          base?.monthsToTarget === 0 ? (
            <Trans id="goals.reached">Reached today</Trans>
          ) : base?.reachMonth ? (
            monthKeyLabel(base.reachMonth, i18n.locale)
          ) : (
            <Trans id="goals.notReached">Not reached in 60 years</Trans>
          )
        }
        hint={
          <span className="space-y-0.5">
            {base?.monthsToTarget ? (
              <span className="block">
                <Trans id="goals.reachIn">
                  In {durationLabel(base.monthsToTarget, i18n)}, at {baseReturn}{" "}
                  real a year.
                </Trans>
              </span>
            ) : null}
            {targetMonth && base?.onTrack != null ? (
              <span
                className={
                  base.onTrack
                    ? "flex items-center gap-1 text-gain"
                    : "flex items-center gap-1 text-caution"
                }
              >
                {base.onTrack ? (
                  <CircleCheck className="size-3.5" aria-hidden="true" />
                ) : (
                  <CircleAlert className="size-3.5" aria-hidden="true" />
                )}
                {base.onTrack ? (
                  <Trans id="goals.onTrack">On track for {targetMonth}.</Trans>
                ) : (
                  <Trans id="goals.behind">
                    Projected balance below target in {targetMonth}.
                  </Trans>
                )}
              </span>
            ) : null}
          </span>
        }
      />
    </StatStrip>
  );
}
