import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type { Currency } from "@portifolio-tracker/shared";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseMoneyInput } from "@/lib/numeric-input";

/** Payday starts here: one number, then the split on the contribute page. */
export function ContributeCard({ currency }: { currency: Currency }) {
  const { i18n } = useLingui();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const amount = parseMoneyInput(text);
  const invalid = text !== "" && amount === null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (invalid) return;
    void navigate({
      to: "/contribute",
      search: amount === null ? {} : { amount, currency },
    });
  }

  return (
    <Card>
      <CardContent>
        <form
          onSubmit={submit}
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <Label htmlFor="overview-amount" className="text-base">
              <Trans id="overview.payday">Money to invest?</Trans>
            </Label>
            <p className="mt-1 text-sm text-muted-foreground">
              <Trans id="overview.paydayHint">
                Type the amount and see what to buy.
              </Trans>
            </p>
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1 sm:w-48 sm:flex-none">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                {currency === "BRL" ? "R$" : "$"}
              </span>
              <Input
                id="overview-amount"
                value={text}
                inputMode="decimal"
                autoComplete="off"
                placeholder={i18n._(
                  t({ id: "contribute.amountPlaceholder", message: "5,000" }),
                )}
                aria-invalid={invalid}
                className="pl-10 tabular-nums"
                onChange={(event) => setText(event.target.value)}
              />
            </div>
            <Button type="submit" disabled={invalid}>
              <Trans id="overview.paydayAction">See the split</Trans>
              <ArrowRight aria-hidden="true" />
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
