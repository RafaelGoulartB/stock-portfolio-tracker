import { Trans } from "@lingui/react/macro";
import type { Currency } from "@portifolio-tracker/shared";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatMoney } from "@/lib/format";
import type { ContributionPlan } from "../../../../api/src/domain/contribution";
import type { CashChoice, CashIssue } from "./use-contribution-plan";

export function CashReuse({
  plan,
  balance,
  currency,
  choice,
  issue,
  onChange,
}: {
  plan: Pick<ContributionPlan, "cashAvailable" | "cashUsed" | "cashAfter">;
  balance: string;
  currency: Currency;
  choice: CashChoice | null;
  issue: CashIssue;
  onChange: (choice: CashChoice | null) => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-start gap-2">
        <Checkbox
          id="contribute-reuse"
          className="mt-0.5"
          checked={choice !== null}
          aria-describedby="reuse-info"
          onCheckedChange={(checked) =>
            onChange(checked === true ? { mode: "use", text: "" } : null)
          }
        />
        <Label htmlFor="contribute-reuse" className="text-sm leading-5">
          <Trans id="contribute.reuse">
            Use part of the {formatMoney(plan.cashAvailable, currency)} above
            the cash target
          </Trans>
        </Label>
      </div>
      <p className="pl-6 text-xs text-muted-foreground" id="reuse-info">
        <Trans id="contribute.reuseHint">
          Calculated after this deposit. Leave emergency funds and upcoming
          expenses untouched.
        </Trans>
      </p>
      {choice && (
        <div className="space-y-3 pt-1 sm:pl-6">
          <div className="flex flex-wrap justify-between gap-1 text-sm">
            <span className="text-muted-foreground">
              <Trans id="reuse.current">Current cash balance</Trans>
            </span>
            <span className="font-medium tabular-nums">
              {formatMoney(balance, currency)}
            </span>
          </div>
          <span className="sr-only" id="reuse-rule">
            <Trans id="reuse.rule">Cash limit for this deposit</Trans>
          </span>
          <ToggleGroup
            type="single"
            value={choice.mode}
            variant="outline"
            size="sm"
            aria-labelledby="reuse-rule"
            className="w-full max-w-80"
            onValueChange={(mode) => {
              if ((mode === "use" || mode === "keep") && mode !== choice.mode)
                onChange({ mode, text: "" });
            }}
          >
            <ToggleGroupItem
              value="use"
              className="h-auto min-h-9 whitespace-normal text-xs"
            >
              <Trans id="reuse.use">Use up to</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="keep"
              className="h-auto min-h-9 whitespace-normal text-xs"
            >
              <Trans id="reuse.keep">Keep at least</Trans>
            </ToggleGroupItem>
          </ToggleGroup>
          <div className="space-y-1.5">
            <Label htmlFor="reuse-limit" className="text-xs">
              {choice.mode === "keep" ? (
                <Trans id="reuse.floor">
                  Minimum cash balance ({currency})
                </Trans>
              ) : (
                <Trans id="contribute.limit">
                  Maximum to use in {currency}
                </Trans>
              )}
            </Label>
            <Input
              id="reuse-limit"
              className="max-w-48 tabular-nums"
              autoComplete="off"
              inputMode="decimal"
              value={choice.text}
              aria-required="true"
              aria-invalid={issue !== null && issue !== "empty"}
              aria-describedby="reuse-feedback"
              onChange={(e) => onChange({ ...choice, text: e.target.value })}
            />
          </div>
          <div
            id="reuse-feedback"
            aria-live="polite"
            className="space-y-2 text-xs text-muted-foreground"
          >
            {issue === "empty" ? (
              <p>
                <Trans id="reuse.enter">
                  Enter a limit for this deposit or uncheck the option. No cash
                  is used yet.
                </Trans>
              </p>
            ) : issue === "invalid" ? (
              <p className="text-destructive">
                <Trans id="contribute.invalidCurrencyAmount">
                  Enter a positive amount in {currency} with up to two decimal
                  places.
                </Trans>
              </p>
            ) : issue ? (
              <p className="text-destructive">
                {issue.maximum !== null ? (
                  <Trans id="reuse.wholeCents">
                    The current balance covers up to{" "}
                    {formatMoney(issue.maximum, currency)} in whole cents. Lower
                    the minimum or uncheck the option to use new money only.
                  </Trans>
                ) : (
                  <Trans id="reuse.unavailable">
                    Cash or exchange rate unavailable. Uncheck the option to use
                    new money only.
                  </Trans>
                )}
              </p>
            ) : (
              <>
                <p>
                  <Trans id="contribute.needed">
                    Only {formatMoney(plan.cashUsed, currency)} of existing cash
                    is needed for these orders. Nothing is withdrawn here.
                  </Trans>
                </p>
                {plan.cashAfter !== null && (
                  <div className="flex flex-wrap justify-between gap-1 text-sm text-foreground">
                    <span>
                      <Trans id="reuse.left">
                        Estimated cash after the plan
                      </Trans>
                    </span>
                    <span className="font-medium tabular-nums">
                      {formatMoney(plan.cashAfter, currency)}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
