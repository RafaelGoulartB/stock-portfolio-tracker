import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type Currency,
  GOAL_MAX_YEARS,
  signedDecimal,
  weightRatio,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney } from "@/lib/format";
import {
  formatMoneyInput,
  formatPercentInput,
  parsePercentInput,
} from "@/lib/numeric-input";
import { compareWithdrawals } from "../../../../api/src/domain/withdrawals";
import { durationLabel, trialAmount } from "./types";

type Props = {
  active: boolean;
  currency: Currency;
  currentValue: string;
  target: string;
  initialWithdrawal: string;
  initialReturn: string;
};

export function WithdrawalTrial({
  active,
  currency,
  currentValue,
  target,
  initialWithdrawal,
  initialReturn,
}: Props) {
  const { i18n } = useLingui();
  const id = useId();
  const [source, setSource] = useState("target");
  const [text, setText] = useState<string | null>(null);
  const [horizon, setHorizon] = useState("30");
  const [shock, setShock] = useState("20");
  const [yearly, setYearly] = useState<string | null>(null);
  const startingValue = source === "target" ? target : currentValue;
  const monthlyWithdrawal = trialAmount(text ?? initialWithdrawal, currency);
  const years = Number(horizon);
  const validYears =
    /^\d{1,2}$/.test(horizon) && years >= 1 && years <= GOAL_MAX_YEARS;
  const annualReturn =
    yearly === null ? initialReturn : parsePercentInput(yearly);
  const validReturn =
    !!annualReturn &&
    signedDecimal.safeParse(annualReturn).success &&
    Number(annualReturn) >= -1 &&
    Number(annualReturn) <= 0.2;
  const drop = parsePercentInput(shock);
  const validDrop = !!drop && weightRatio.safeParse(drop).success;
  const paths =
    active && monthlyWithdrawal && validDrop && validReturn && validYears
      ? compareWithdrawals({
          startingValue,
          monthlyWithdrawal,
          years,
          annualReturn,
          drop,
        })
      : null;
  return (
    <Card className="gap-5">
      <CardHeader className="px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="leading-snug">
            <Trans id="trial.withdrawTitle">
              How long could I keep withdrawing?
            </Trans>
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSource("target");
              setText(null);
              setHorizon("30");
              setShock("20");
              setYearly(null);
            }}
          >
            <RotateCcw aria-hidden="true" />
            <Trans id="trial.reset">Reset</Trans>
          </Button>
        </div>
        <CardDescription>
          <Trans id="trial.withdrawIntro">
            Compare a single loss on the entire balance at the start of the
            first or last year. Withdrawals stay fixed in today’s money. Your
            saved plan stays unchanged.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 px-4 sm:px-6">
        <div className="grid min-w-0 grid-cols-2 items-end gap-3 lg:grid-cols-[1.6fr_1fr_0.6fr_1fr_1fr]">
          <div className="col-span-2 min-w-0 space-y-2 lg:col-span-1">
            <Label htmlFor={`${id}-source`}>
              <Trans id="trial.source">Starting balance</Trans>
            </Label>
            <Select value={source} onValueChange={setSource}>
              <SelectTrigger id={`${id}-source`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="target">
                  <Trans id="trial.target">
                    Goal · {formatMoney(target, currency)}
                  </Trans>
                </SelectItem>
                <SelectItem value="today">
                  <Trans id="trial.today">
                    Today · {formatMoney(currentValue, currency)}
                  </Trans>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor={`${id}-amount`}>
              <Trans id="trial.payment">Monthly withdrawal ({currency})</Trans>
            </Label>
            <Input
              id={`${id}-amount`}
              inputMode="decimal"
              value={text ?? formatMoneyInput(initialWithdrawal)}
              aria-invalid={!monthlyWithdrawal}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-years`}>
              <Trans id="trial.years">Years</Trans>
            </Label>
            <Input
              id={`${id}-years`}
              inputMode="numeric"
              value={horizon}
              aria-invalid={!validYears}
              onChange={(event) => setHorizon(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-yearly`}>
              <Trans id="trial.real">Annual real return (%)</Trans>
            </Label>
            <Input
              id={`${id}-yearly`}
              value={yearly ?? formatPercentInput(initialReturn)}
              aria-invalid={!validReturn}
              onChange={(event) => setYearly(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-shock`}>
              <Trans id="trial.shock">Extra loss (%)</Trans>
            </Label>
            <Input
              id={`${id}-shock`}
              inputMode="decimal"
              value={shock}
              aria-invalid={!validDrop}
              onChange={(event) => setShock(event.target.value)}
            />
          </div>
        </div>
        {paths ? (
          <div className="divide-y rounded-xl border px-4" aria-live="polite">
            {paths.map(
              ({ timing, fundedMonths, finalBalance, monthlyLimit }) => {
                const complete = finalBalance !== null;
                return (
                  <section
                    key={timing}
                    className="grid items-center gap-x-8 gap-y-2 py-4 text-sm md:grid-cols-[1.3fr_1fr_1fr]"
                  >
                    <div className="min-w-0 space-y-2">
                      <h3 className="flex flex-wrap items-baseline justify-between gap-x-2 font-medium">
                        {timing === "none" ? (
                          <Trans id="trial.noShock">No extra loss</Trans>
                        ) : timing === "early" ? (
                          <Trans id="trial.early">Loss in the first year</Trans>
                        ) : (
                          <Trans id="trial.late">Loss in the final year</Trans>
                        )}
                        <span className="text-xs tabular-nums">
                          {durationLabel(fundedMonths, i18n)}
                        </span>
                      </h3>
                      <div
                        aria-hidden="true"
                        className="h-2 overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className={
                            complete ? "h-full bg-gain" : "h-full bg-loss"
                          }
                          style={{
                            width: `${(100 * fundedMonths) / (years * 12)}%`,
                          }}
                        />
                      </div>
                    </div>
                    <p className="flex flex-wrap justify-between gap-x-2 md:block">
                      <span className="text-muted-foreground md:block">
                        {complete ? (
                          <Trans id="trial.end">Ending balance</Trans>
                        ) : (
                          <Trans id="trial.shortfall">First shortfall</Trans>
                        )}
                      </span>
                      <span
                        className={
                          complete
                            ? "font-medium tabular-nums"
                            : "font-medium tabular-nums text-loss"
                        }
                      >
                        {complete ? (
                          formatMoney(finalBalance, currency)
                        ) : (
                          <Trans id="trial.month">
                            Month {fundedMonths + 1}
                          </Trans>
                        )}
                      </span>
                    </p>
                    <p className="flex flex-wrap justify-between gap-x-2 md:block">
                      <span className="text-muted-foreground md:block">
                        <Trans id="trial.limit">
                          Monthly limit in this test
                        </Trans>
                      </span>
                      <span className="font-medium tabular-nums">
                        {formatMoney(monthlyLimit, currency)}
                      </span>
                    </p>
                  </section>
                );
              },
            )}
          </div>
        ) : active ? (
          <p role="alert" className="text-sm text-destructive">
            <Trans id="trial.invalidWithdrawal">
              Use zero or more in whole cents, 1 to {GOAL_MAX_YEARS} years, a
              real return from −100% to 20% and a loss from 0% to 100%.
            </Trans>
          </p>
        ) : null}
        <p className="max-w-4xl text-xs leading-relaxed text-muted-foreground">
          <Trans id="trial.withdrawTerms">
            Each bar counts full month-end withdrawals with no new deposits. The
            return is constant after inflation, fees and taxes. The limit can
            exhaust the balance and only applies to these assumptions. Future
            losses and expenses may differ.
          </Trans>
        </p>
      </CardContent>
    </Card>
  );
}
