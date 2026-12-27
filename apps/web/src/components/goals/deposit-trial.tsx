import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type Currency,
  GOAL_MAX_YEARS,
  GOAL_SCENARIOS,
  type GoalSettingsInput,
  goalMonthSchema,
} from "@portifolio-tracker/shared";
import { RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney } from "@/lib/format";
import { formatMoneyInput, formatPercentInput } from "@/lib/numeric-input";
import { addMonths, projectGoal } from "../../../../api/src/domain/goals";
import { scenarioLabel } from "./projection-card";
import { type GoalProjection, monthKeyLabel, trialAmount } from "./types";

type Props = {
  active: boolean;
  goal: GoalSettingsInput;
  currency: Currency;
  currentValue: string;
  currentMonth: string;
  monthly: string;
  projection: GoalProjection;
};

export function DepositTrial({
  active,
  goal,
  currency,
  currentValue,
  currentMonth,
  monthly,
  projection,
}: Props) {
  const { i18n } = useLingui();
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [pause, setPause] = useState("0");
  const max = GOAL_MAX_YEARS * 12;
  const minMonth = addMonths(currentMonth, 1);
  const maxMonth = addMonths(currentMonth, max);
  const savedMonth =
    goal.targetMonth &&
    goal.targetMonth >= minMonth &&
    goal.targetMonth <= maxMonth
      ? goal.targetMonth
      : "";
  const [chosenMonth, setMonth] = useState<string | null>(null);
  const targetMonth = chosenMonth ?? savedMonth;
  const validMonth =
    !targetMonth ||
    (goalMonthSchema.safeParse(targetMonth).success &&
      targetMonth >= minMonth &&
      targetMonth <= maxMonth);
  const validPause = /^\d{1,3}$/.test(pause) && Number(pause) <= max;
  const amount = trialAmount(text ?? monthly, currency);
  const result =
    active && validMonth && validPause && amount !== null
      ? projectGoal({
          currentValue,
          currentMonth,
          targetMonth: targetMonth || null,
          targetValue: projection.targetValue,
          monthlyContribution: amount,
          pauseMonths: Number(pause),
          withdrawalRate: goal.withdrawalRate,
          scenarios: GOAL_SCENARIOS.map((scenario) => ({
            scenario,
            annualReturn: goal[`${scenario}Return`],
          })),
        })
      : null;
  const date = (key: string | null) =>
    key === currentMonth ? (
      <Trans id="goals.reached">Reached today</Trans>
    ) : key ? (
      monthKeyLabel(key, i18n.locale)
    ) : (
      <Trans id="goals.notReached">Not reached in 60 years</Trans>
    );
  const deadline =
    targetMonth && validMonth ? monthKeyLabel(targetMonth, i18n.locale) : null;

  return (
    <Card className="gap-5">
      <CardHeader className="px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="leading-snug">
            <Trans id="trial.depositTitle">
              What if my contributions change?
            </Trans>
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setText(null);
              setPause("0");
              setMonth(null);
            }}
          >
            <RotateCcw aria-hidden="true" />
            <Trans id="trial.reset">Reset</Trans>
          </Button>
        </div>
        <CardDescription>
          <Trans id="trial.depositIntro">
            Your saved plan adds {formatMoney(monthly, currency)} a month. Try a
            different amount or skip the first few months. Nothing here changes
            your goal.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 px-4 sm:px-6">
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
          <div className="min-w-0 space-y-2">
            <Label htmlFor={`${id}-amount`}>
              <Trans id="trial.monthly">Monthly amount ({currency})</Trans>
            </Label>
            <Input
              id={`${id}-amount`}
              inputMode="decimal"
              value={text ?? formatMoneyInput(monthly)}
              aria-invalid={!amount}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-pause`}>
              <Trans id="trial.pause">Months on pause</Trans>
            </Label>
            <Input
              id={`${id}-pause`}
              inputMode="numeric"
              value={pause}
              aria-invalid={!validPause}
              onChange={(event) => setPause(event.target.value)}
            />
          </div>
          <div className="col-span-2 min-w-0 space-y-2 sm:col-span-1">
            <Label htmlFor={`${id}-when`}>
              <Trans id="goals.targetMonth">Reach it by (optional)</Trans>
            </Label>
            <Input
              id={`${id}-when`}
              type="month"
              min={minMonth}
              max={maxMonth}
              value={targetMonth}
              aria-invalid={!validMonth}
              onChange={(event) => setMonth(event.target.value)}
            />
          </div>
        </div>
        {!result && active ? (
          <p role="alert" className="text-sm text-destructive">
            <Trans id="trial.invalidDeposit">
              Use zero or more in whole cents, a pause of 0 to {max} months and
              a future date within {GOAL_MAX_YEARS} years or no date.
            </Trans>
          </p>
        ) : null}
        {result ? (
          <div aria-live="polite" className="grid gap-3 lg:grid-cols-3">
            {result.scenarios.map((entry) => {
              const saved = projection.scenarios.find(
                (item) => item.scenario === entry.scenario,
              );
              return (
                <section
                  key={entry.scenario}
                  className="min-w-0 space-y-3 rounded-xl border p-4 text-sm"
                >
                  <h3 className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    {scenarioLabel(entry.scenario)}
                    <span className="text-xs font-medium text-muted-foreground">
                      {formatPercentInput(goal[`${entry.scenario}Return`])}%
                    </span>
                  </h3>
                  <dl className="space-y-2 tabular-nums [&>div]:flex [&>div]:flex-wrap [&>div]:justify-between [&>div]:gap-x-2 [&_dd]:ml-auto [&_dt]:text-muted-foreground">
                    <div>
                      <dt>
                        <Trans id="trial.saved">Saved plan</Trans>
                      </dt>
                      <dd>{date(saved?.reachMonth ?? null)}</dd>
                    </div>
                    <div>
                      <dt>
                        <Trans id="trial.reach">With this change</Trans>
                      </dt>
                      <dd className="font-semibold">
                        {date(entry.reachMonth)}
                      </dd>
                    </div>
                    {deadline && entry.valueAtTargetMonth ? (
                      <>
                        <div className="border-t pt-3">
                          <dt>
                            <Trans id="trial.balanceAt">In {deadline}</Trans>
                          </dt>
                          <dd>
                            {formatMoney(entry.valueAtTargetMonth, currency)}
                            {entry.monthsToTarget === 0 &&
                            entry.onTrack === false ? (
                              <span className="block text-xs font-medium text-caution">
                                <Trans id="goals.fallsShort">
                                  Below target on this date
                                </Trans>
                              </span>
                            ) : null}
                          </dd>
                        </div>
                        <div>
                          <dt>
                            <Trans id="trial.required">Needed per month</Trans>
                          </dt>
                          <dd className="font-semibold">
                            {entry.requiredMonthlyContribution === null ? (
                              <Trans id="trial.noMonths">No months left</Trans>
                            ) : (
                              formatMoney(
                                entry.requiredMonthlyContribution,
                                currency,
                              )
                            )}
                          </dd>
                        </div>
                      </>
                    ) : null}
                  </dl>
                </section>
              );
            })}
          </div>
        ) : null}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {deadline ? (
            <Trans id="trial.depositTerms">
              The monthly amount needed for {deadline} starts after any pause.
              Returns still apply during the pause. Payments arrive at
              month-end. Returns are fixed real annual assumptions in today’s
              money.
            </Trans>
          ) : (
            <Trans id="trial.noDate">
              Choose a future month to find the contribution needed after a
              pause. Each scenario assumes a constant real annual return and
              deposits at month-end.
            </Trans>
          )}
        </p>
      </CardContent>
    </Card>
  );
}
