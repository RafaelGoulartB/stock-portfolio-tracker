import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { Check, Wallet } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatMoney, formatQuantity, formatTradeDate } from "@/lib/format";
import { ledgerToday } from "@/lib/ledger-day";
import {
  formatMoneyInput,
  multiplyToCents,
  parseMoneyInput,
} from "@/lib/numeric-input";
import { cashErrorMessage } from "@/lib/trpcErrors";
import { usePortfolioRefresh } from "@/lib/use-portfolio-refresh";
import type { reconcileCash } from "../../../../api/src/domain/contribution";
import { toDecimal } from "../../../../api/src/lib/decimal";
import type { ContributionDraft, DraftReceipt, DraftStatus } from "./draft";

export function CashLine({
  cash,
  funds,
  displayCurrency,
  queryInput,
  isPending,
  onStatus,
}: {
  cash: NonNullable<ContributionDraft["cash"]>;
  funds: ReturnType<typeof reconcileCash>;
  displayCurrency: "BRL" | "USD";
  queryInput: ReturnType<typeof usePortfolioQueryInput>;
  isPending: () => boolean;
  onStatus: (status: DraftStatus, receipt?: DraftReceipt) => void;
}) {
  const { i18n } = useLingui();
  const refresh = usePortfolioRefresh();
  const [appliedOn, setDay] = useState(() => ledgerToday());
  const [text, setText] = useState(() =>
    formatMoneyInput(cash.amount, i18n.locale),
  );
  const debit = cash.expectedBalanceBrl !== undefined;
  // Only old checklists need a live conversion. Reopening a new checklist
  // must not change how much BRL its USD amount represents.
  const fx = trpc.allocation.list.useQuery(queryInput, {
    select: (data) => data.fx.usdBrlRate,
    enabled:
      !cash.usdBrlRate &&
      displayCurrency === "USD" &&
      cash.status === "pending",
  });
  const rate = cash.usdBrlRate ?? fx.data ?? undefined;
  const missingRate = displayCurrency === "USD" && !rate;
  const sending = useRef(false);
  const add = trpc.allocation.addCash.useMutation();
  const reuse = trpc.allocation.reuseCash.useMutation();
  const busy = add.isPending || reuse.isPending;
  const amount = parseMoneyInput(text, displayCurrency);
  const invalid =
    !amount ||
    !/^\d{1,14}(\.\d{1,2})?$/.test(amount) ||
    Number(amount) <= 0 ||
    (debit && toDecimal(amount) > toDecimal(cash.amount));
  const planned = formatMoney(cash.amount, displayCurrency);
  async function record(event: FormEvent) {
    event.preventDefault();
    if (sending.current || !isPending() || invalid || !amount || missingRate)
      return;
    sending.current = true;
    const input = {
      id: cash.id,
      amount,
      displayCurrency,
      usdBrlRate: rate,
      appliedOn,
    };
    try {
      if (cash.expectedBalanceBrl !== undefined) {
        await reuse.mutateAsync({
          ...input,
          expectedBalanceBrl: cash.expectedBalanceBrl,
        });
      } else {
        await add.mutateAsync(input);
      }
      onStatus("recorded", { amount, date: appliedOn });
      toast.success(
        i18n._(t({ id: "contribute.cashRecorded", message: "Cash updated" })),
      );
      await refresh();
    } catch (error) {
      toast.error(cashErrorMessage(error));
    } finally {
      sending.current = false;
    }
  }

  return (
    <li className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-background">
          <Wallet
            className="size-3.5 text-muted-foreground"
            aria-hidden="true"
          />
        </span>
        <div className="min-w-0 flex-1 basis-44">
          <p className="text-sm font-medium">
            {debit ? (
              <Trans id="contribute.existing">From existing cash</Trans>
            ) : (
              <Trans id="contribute.cashTitle">Cash</Trans>
            )}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {debit ? (
              <Trans id="contribute.debitPlanned">
                Planned withdrawal of up to {planned}
              </Trans>
            ) : (
              <Trans id="contribute.creditPlanned">
                Planned deposit of {planned}
              </Trans>
            )}
          </p>
        </div>
        {cash.status === "recorded" ? (
          <span className="inline-flex max-w-full items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
            <Check className="size-4 text-gain" aria-hidden="true" />
            {cash.receipt ? (
              <span>
                {formatMoney(cash.receipt.amount, displayCurrency)} ·{" "}
                {formatTradeDate(cash.receipt.date)}
              </span>
            ) : (
              <Trans id="contribute.statusRecorded">Recorded</Trans>
            )}
          </span>
        ) : cash.status === "skipped" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onStatus("pending")}
          >
            <Trans id="contribute.undoSkip">Undo skip</Trans>
          </Button>
        ) : null}
      </div>
      {cash.status === "pending" && funds && funds.suggested !== cash.amount ? (
        <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
          {funds.suggested ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                <Trans id="contribute.reconcile">
                  Based on the recorded purchases and exchange rates
                </Trans>
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  setText(formatMoneyInput(funds.suggested ?? "0", i18n.locale))
                }
              >
                <Trans id="contribute.useActual">
                  Use {formatMoney(funds.suggested, displayCurrency)}
                </Trans>
              </Button>
            </div>
          ) : (
            <Trans id="contribute.directionChanged">
              The actual purchases do not match this planned cash movement. Skip
              it if it did not happen.
            </Trans>
          )}
        </div>
      ) : null}
      {cash.status === "pending" ? (
        <form
          onSubmit={record}
          className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
        >
          <div className="space-y-1.5">
            <Label className="text-xs" htmlFor="cash-actual">
              <Trans id="contribute.cashActual">
                Actual amount in {displayCurrency}
              </Trans>
            </Label>
            <Input
              id="cash-actual"
              className="h-9"
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={invalid}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs" htmlFor="cash-applied">
              <Trans id="contribute.date">Date</Trans>
            </Label>
            <Input
              id="cash-applied"
              className="h-9"
              type="date"
              required
              max={ledgerToday()}
              value={appliedOn}
              onChange={(e) => setDay(e.target.value)}
            />
          </div>
          <div className="col-span-full flex flex-wrap items-center justify-end gap-1 sm:col-span-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onStatus("skipped")}
            >
              <Trans id="contribute.skip">Skip</Trans>
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={busy || invalid || missingRate}
            >
              {debit ? (
                <Trans id="contribute.debitAction">Record withdrawal</Trans>
              ) : (
                <Trans id="contribute.cashAction">Add to cash</Trans>
              )}
            </Button>
          </div>
          <div className="col-span-full text-xs text-muted-foreground">
            {invalid ? (
              <p role="alert" className="text-destructive">
                {debit ? (
                  <Trans id="contribute.invalidWithdrawal">
                    Enter a positive amount up to {planned} with at most two
                    decimals.
                  </Trans>
                ) : (
                  <Trans id="contribute.invalidCurrencyAmountCash">
                    Enter a positive amount in {displayCurrency} with up to two
                    decimal places.
                  </Trans>
                )}
              </p>
            ) : null}
            {missingRate ? (
              <p role="alert">
                <Trans id="contribute.cashMissingRate">
                  Set a USD/BRL rate before recording cash.
                </Trans>
              </p>
            ) : displayCurrency === "USD" && rate && !invalid && amount ? (
              <p>
                <Trans id="contribute.cashConverted">
                  Cash balance changes by{" "}
                  {formatMoney(multiplyToCents(amount, rate), "BRL")} at{" "}
                  {formatQuantity(rate)} BRL per USD.
                </Trans>
              </p>
            ) : null}
            <p>
              {debit ? (
                <Trans id="contribute.debitHint">
                  Record only what you already withdrew to fund these orders.
                  This reduces cash and offsets purchases in the monthly total.
                </Trans>
              ) : (
                <Trans id="contribute.creditHint">
                  Record only new money actually added to cash. This counts
                  toward your monthly contribution.
                </Trans>
              )}
            </p>
          </div>
        </form>
      ) : null}
    </li>
  );
}
