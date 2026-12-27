import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type { Currency } from "@portifolio-tracker/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, ListChecks } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  isDraftSettled,
  useContributionDraft,
} from "@/components/contribute/draft";
import { StatementDialog } from "@/components/goals/statement-dialog";
import type { GoalOverview } from "@/components/goals/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney, formatTradeDate } from "@/lib/format";
import { formatMoneyInput, parseMoneyInput } from "@/lib/numeric-input";

export function ContributeCard({
  currency,
  goals,
  userId,
}: {
  currency: Currency;
  goals: GoalOverview | undefined;
  userId: string;
}) {
  const { i18n } = useLingui();
  const navigate = useNavigate();
  const { draft } = useContributionDraft(userId);
  const [text, setText] = useState<string | null>(null);
  const remaining = goals?.remainingMonthlyContribution;
  const complete = remaining === "0.00";
  const suggestion =
    remaining && Number(remaining) > 0
      ? formatMoneyInput(remaining, i18n.locale)
      : "";
  const value = text ?? suggestion;
  const amount = parseMoneyInput(value, currency);
  const invalid =
    value !== "" &&
    (!amount || !/^\d{1,12}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (invalid) return;
    void navigate({
      to: "/contribute",
      search: amount === null ? {} : { amount, currency },
    });
  }
  if (draft)
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ListChecks
              aria-hidden="true"
              className="size-5 shrink-0 text-muted-foreground"
            />
            <div>
              <h2 className="font-medium">
                {isDraftSettled(draft) ? (
                  <Trans id="contribute.finished">Checklist complete</Trans>
                ) : (
                  <Trans id="overview.pending">Contribution in progress</Trans>
                )}
              </h2>
              <p className="text-sm text-muted-foreground">
                <Trans id="overview.draft">
                  {formatMoney(draft.amount, draft.displayCurrency)} planned on{" "}
                  {formatTradeDate(draft.createdAt)} in this browser
                </Trans>
              </p>
            </div>
          </div>
          <Button asChild>
            <Link to="/contribute">
              <Trans id="overview.resume">Open checklist</Trans>
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  return (
    <Card>
      <CardContent>
        <form
          onSubmit={submit}
          className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
        >
          <div className="max-w-lg">
            <Label htmlFor="overview-amount" className="text-base">
              {complete ? (
                <Trans id="overview.planMet">Monthly plan covered</Trans>
              ) : remaining ? (
                <Trans id="overview.leftToInvest">
                  About {formatMoney(remaining, currency)} left in your monthly
                  plan
                </Trans>
              ) : (
                <Trans id="overview.payday">Money to invest?</Trans>
              )}
            </Label>
            <p
              id="overview-amount-hint"
              className="mt-1 text-sm text-muted-foreground"
            >
              {goals?.contributions.currentMonthIncomplete ||
              goals?.budget?.amount === null ? (
                <Trans id="contribute.incomplete">
                  Missing FX rates make this month incomplete. Enter an amount
                  you can afford.
                </Trans>
              ) : complete ? (
                <Trans id="overview.noRush">
                  No further contribution is planned this month. You can still
                  simulate an extra deposit.
                </Trans>
              ) : remaining ? (
                <Trans id="overview.affordable">
                  Adjust the amount to what you can set aside after expenses and
                  your emergency reserve.
                </Trans>
              ) : (
                <Trans id="overview.simulate">
                  Enter an amount to compare your holdings with your targets.
                </Trans>
              )}
            </p>
            {goals ? (
              <StatementDialog key={currency} overview={goals} compact />
            ) : null}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-28 flex-1 md:w-44 md:flex-none">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                  {currency === "BRL" ? "R$" : "$"}
                </span>
                <Input
                  id="overview-amount"
                  value={value}
                  inputMode="decimal"
                  autoComplete="off"
                  aria-describedby="overview-amount-hint"
                  aria-invalid={invalid}
                  className="pl-10 tabular-nums"
                  onChange={(event) => setText(event.target.value)}
                />
              </div>
              <Button
                type="submit"
                variant={complete ? "outline" : "default"}
                disabled={invalid}
              >
                <Trans id="overview.planDeposit">Plan deposit</Trans>
                <ArrowRight aria-hidden="true" />
              </Button>
            </div>
            {invalid ? (
              <p role="alert" className="max-w-xs text-xs text-destructive">
                <Trans id="contribute.invalidCurrencyAmount">
                  Enter a positive amount in {currency} with up to two decimal
                  places.
                </Trans>
              </p>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
