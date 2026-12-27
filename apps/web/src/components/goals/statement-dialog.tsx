import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  ADJUSTMENT_NOTE_MAX,
  adjustContributionInput,
  contributionAdjustmentSchema,
} from "@portifolio-tracker/shared";
import { ListChecks } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/api";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { formatDecimalInput, parseMoneyInput } from "@/lib/numeric-input";
import { contributionDifference } from "../../../../api/src/domain/goals";
import { type GoalOverview, monthKeyLabel } from "./types";

function money(text: string) {
  if (!text.trim()) return "0";
  const value = parseMoneyInput(text);
  return value && /^\d{1,14}(\.\d{1,2})?$/.test(value) && !text.includes("%")
    ? value
    : null;
}

/** Keep the displayed estimate and revision frozen until the user closes the dialog. */
function StatementForm({
  overview,
  close,
}: {
  overview: GoalOverview;
  close: () => void;
}) {
  const { i18n } = useLingui();
  const id = useId();
  const utils = trpc.useUtils();
  const [snapshot] = useState(overview);
  const history = snapshot.contributions;
  const [month, setMonth] = useState(history.currentMonthKey);
  const previous = history.adjustments.find((item) => item.month === month);
  const currency = previous?.currency ?? snapshot.displayCurrency;
  const usdBrlRate = previous?.usdBrlRate ?? snapshot.usdBrlRate;
  const current =
    previous?.net ??
    history.months.find((entry) => entry.key === month)?.amount ??
    "0.00";
  const estimate = previous?.estimate ?? current;
  const [deposits, setDeposits] = useState("");
  const [withdrawals, setWithdrawals] = useState("");
  const [note, setNote] = useState(previous?.note ?? "");
  const [removing, setRemoving] = useState(false);
  const validMonth =
    contributionAdjustmentSchema.shape.month.safeParse(month).success &&
    month <= history.currentMonthKey;
  const partial = history.incompleteMonths.includes(month);
  const deposited = money(deposits);
  const withdrawn = money(withdrawals);
  const actualNet =
    deposited !== null &&
    withdrawn !== null &&
    (deposits.trim() || withdrawals.trim())
      ? contributionDifference(deposited, withdrawn)
      : null;
  const difference =
    actualNet !== null ? contributionDifference(actualNet, estimate) : null;
  const value = adjustContributionInput.safeParse({
    month,
    currency,
    usdBrlRate,
    actualNet,
    expectedEstimate: estimate,
    expectedRevision: previous?.revision ?? null,
    note: note.trim() || null,
  });
  const fits =
    difference &&
    contributionAdjustmentSchema.shape.amount.safeParse(difference).success;

  function changeMonth(value: string) {
    setMonth(value);
    setDeposits("");
    setWithdrawals("");
    setNote(
      history.adjustments.find((entry) => entry.month === value)?.note ?? "",
    );
    setRemoving(false);
  }
  function refresh() {
    void utils.goals.overview.invalidate();
    void utils.data.summary.invalidate();
  }
  function onError(error: { message: string }) {
    if (error.message === "CONTRIBUTION_CHANGED") refresh();
  }
  const save = trpc.goals.adjustContribution.useMutation({
    onSuccess: () => {
      toast.success(
        i18n._(
          t({
            id: "statement.saved",
            message: "Monthly contribution adjusted",
          }),
        ),
      );
      refresh();
      close();
    },
    onError,
  });
  const remove = trpc.goals.removeAdjustment.useMutation({
    onSuccess: () => {
      toast.success(
        i18n._(
          t({ id: "statement.removed", message: "Ledger estimate restored" }),
        ),
      );
      refresh();
      close();
    },
    onError,
  });
  const pending = save.isPending || remove.isPending;
  const error = save.error ?? remove.error;
  const stale = error?.message === "CONTRIBUTION_CHANGED";
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <Trans id="statement.title">Check monthly contributions</Trans>
        </DialogTitle>
        <DialogDescription>
          <Trans id="statement.scope">
            Compare the estimate with your statement. Correcting a month only
            changes contribution tracking and the remaining monthly budget.
          </Trans>
        </DialogDescription>
      </DialogHeader>
      <fieldset
        className="min-w-0 space-y-4 text-sm"
        disabled={pending || stale}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={`${id}-month`}>
            <Trans id="statement.month">Statement month</Trans>
          </Label>
          <Input
            type="month"
            className="w-auto max-w-full"
            id={`${id}-month`}
            value={month}
            max={history.currentMonthKey}
            onChange={(event) => changeMonth(event.target.value)}
            aria-invalid={!validMonth}
          />
        </div>
        {history.adjustments.length ? (
          <details className="text-xs">
            <summary className="cursor-pointer">
              <Trans id="statement.months">
                Adjusted months ({history.adjustments.length})
              </Trans>
            </summary>
            <div className="mt-2 flex max-h-28 flex-wrap gap-2 overflow-auto py-1">
              {[...history.adjustments].reverse().map((entry) => (
                <Button
                  type="button"
                  key={entry.month}
                  size="sm"
                  variant="outline"
                  aria-pressed={month === entry.month}
                  onClick={() => changeMonth(entry.month)}
                >
                  {monthKeyLabel(entry.month, i18n.locale)} ·{" "}
                  {formatSignedMoney(entry.amount, entry.currency)}
                </Button>
              ))}
            </div>
          </details>
        ) : null}
        {!validMonth ? (
          <p role="alert" className="text-xs text-destructive">
            <Trans id="statement.past">
              Choose this month or an earlier one.
            </Trans>
          </p>
        ) : (
          <>
            <div className="space-y-2 rounded-lg bg-muted/50 p-3 text-sm tabular-nums">
              <div className="flex flex-wrap justify-between gap-1">
                <span>
                  <Trans id="statement.estimated">
                    Net purchases and cash flows
                  </Trans>
                </span>
                <span>
                  {partial ? "—" : formatSignedMoney(estimate, currency)}
                </span>
              </div>
              {previous ? (
                <>
                  <div className="flex flex-wrap justify-between gap-1">
                    <span>
                      <Trans id="statement.existing">Saved adjustment</Trans>
                    </span>
                    <span>
                      {formatSignedMoney(previous.amount, previous.currency)}
                    </span>
                  </div>
                  {previous.note ? (
                    <p className="text-xs wrap-anywhere text-muted-foreground">
                      {previous.note}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap justify-between gap-1 border-t pt-2 font-medium">
                    <span>
                      <Trans id="statement.tracked">Counted this month</Trans>
                    </span>
                    <span>
                      {partial ? "—" : formatSignedMoney(current, currency)}
                    </span>
                  </div>
                  {previous.currency !== snapshot.displayCurrency &&
                  previous.converted &&
                  !partial ? (
                    <p className="text-xs text-muted-foreground">
                      <Trans id="statement.foreign">
                        Recorded in {currency}. In the display currency, the
                        total is{" "}
                        {formatMoney(
                          previous.converted,
                          snapshot.displayCurrency,
                        )}
                        .
                      </Trans>
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    className="h-auto px-0 text-xs"
                    variant="link"
                    onClick={() => setRemoving(!removing)}
                  >
                    {removing ? (
                      <Trans id="statement.keep">Keep adjustment</Trans>
                    ) : (
                      <Trans id="statement.undo">Undo adjustment</Trans>
                    )}
                  </Button>
                </>
              ) : null}
            </div>
            {removing ? (
              <p role="status">
                <Trans id="statement.confirmUndo">
                  Remove the adjustment and use the ledger estimate again for{" "}
                  {monthKeyLabel(month, i18n.locale)}?
                </Trans>
              </p>
            ) : partial ? (
              <p role="alert" className="text-sm text-caution">
                <Trans id="statement.missingRate">
                  This month is incomplete. Check the exchange rate or change
                  display currency before correcting it.
                </Trans>
              </p>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">
                  <Trans id="statement.instructions">
                    Count money transferred into or out of the portfolio.
                    Exclude trades within the portfolio, reinvested income and
                    imported opening balances. Enter zero if there were no
                    transfers.
                  </Trans>
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor={`${id}-in`} className="text-xs">
                      <Trans id="statement.in">Deposits in {currency}</Trans>
                    </Label>
                    <Input
                      id={`${id}-in`}
                      inputMode="decimal"
                      value={deposits}
                      autoComplete="off"
                      placeholder="0"
                      aria-invalid={deposited === null}
                      onChange={(event) => setDeposits(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor={`${id}-out`} className="text-xs">
                      <Trans id="statement.out">
                        Withdrawals in {currency}
                      </Trans>
                    </Label>
                    <Input
                      id={`${id}-out`}
                      inputMode="decimal"
                      value={withdrawals}
                      autoComplete="off"
                      placeholder="0"
                      aria-invalid={withdrawn === null}
                      onChange={(event) => setWithdrawals(event.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${id}-why`} className="text-xs">
                    <Trans id="statement.why">Reason (optional)</Trans>
                  </Label>
                  <Input
                    id={`${id}-why`}
                    value={note}
                    maxLength={ADJUSTMENT_NOTE_MAX}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </div>
                {deposited === null || withdrawn === null ? (
                  <p role="alert" className="text-xs text-destructive">
                    <Trans id="statement.invalid">
                      Use nonnegative amounts with up to two decimal places.
                    </Trans>
                  </p>
                ) : null}
                {actualNet !== null && difference !== null ? (
                  <div
                    role="status"
                    className="space-y-1 rounded-lg border p-3"
                  >
                    <p className="font-medium tabular-nums">
                      <Trans id="statement.net">
                        Net new money of {formatMoney(actualNet, currency)}
                      </Trans>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {difference === "0.00" ? (
                        previous ? (
                          <Trans id="statement.matchesUndo">
                            This matches the estimate. Undo the adjustment to
                            use it.
                          </Trans>
                        ) : (
                          <Trans id="statement.matches">
                            This matches the estimate. No adjustment needed.
                          </Trans>
                        )
                      ) : !fits || !value.success ? (
                        <Trans id="statement.outOfRange">
                          This difference is too large to save.
                        </Trans>
                      ) : (
                        <Trans id="statement.delta">
                          The new adjustment of{" "}
                          {formatSignedMoney(difference, currency)} replaces any
                          previous adjustment. Later transactions still count.
                        </Trans>
                      )}
                    </p>
                  </div>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  {history.estimatedMonths.includes(month) ? (
                    <Trans id="contribute.estimatedRate">
                      Some entries this month use today’s exchange rate.
                    </Trans>
                  ) : null}{" "}
                  {usdBrlRate ? (
                    <Trans id="statement.conversion">
                      The adjustment uses{" "}
                      {formatDecimalInput(usdBrlRate, i18n.locale)} BRL per USD
                      when switching currencies.
                    </Trans>
                  ) : (
                    <Trans id="statement.noFx">
                      In the other currency this adjustment will need an
                      exchange rate.
                    </Trans>
                  )}
                </p>
              </>
            )}
          </>
        )}
      </fieldset>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {stale ? (
            <Trans id="statement.changed">
              The month changed. Close and reopen to check the latest figures.
            </Trans>
          ) : (
            <Trans id="statement.failed">
              Could not confirm this adjustment. Check the amounts and try
              again.
            </Trans>
          )}
        </p>
      ) : null}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={pending}>
            <Trans id="common.cancel">Cancel</Trans>
          </Button>
        </DialogClose>
        {removing && previous ? (
          <Button
            type="button"
            variant="destructive"
            disabled={pending || stale}
            onClick={() =>
              remove.mutate({ month, revision: previous.revision })
            }
          >
            <Trans id="statement.remove">Remove adjustment</Trans>
          </Button>
        ) : (
          <Button
            type="button"
            disabled={
              pending ||
              partial ||
              stale ||
              !validMonth ||
              !value.success ||
              !fits
            }
            onClick={() => {
              if (value.success) save.mutate(value.data);
            }}
          >
            <Trans id="statement.save">Save adjustment</Trans>
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

export function StatementDialog({
  overview,
  compact = false,
}: {
  overview: GoalOverview;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant={compact ? "link" : "outline"}
          className={
            compact ? "h-auto px-0 pt-1 text-xs has-[>svg]:px-0" : undefined
          }
        >
          <ListChecks aria-hidden="true" className="size-4" />
          <Trans id="statement.open">Check against statement</Trans>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] max-w-[calc(100%-1.5rem)] overflow-y-auto sm:max-w-lg">
        <StatementForm overview={overview} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
