import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { settledFunding } from "../../../../api/src/domain/contribution";
import type { ContributionDraft } from "./draft";

/** Summary of recorded receipts, never taken as the account's bank statement. */
export function FundingReceipt({
  draft,
  receipts,
  children,
}: {
  draft: ContributionDraft;
  receipts: (string | null)[];
  children?: ReactNode;
}) {
  const { cash, displayCurrency: currency } = draft;
  const funds = settledFunding(
    draft.amount,
    receipts,
    cash
      ? {
          amount:
            cash.status === "recorded" ? (cash.receipt?.amount ?? null) : null,
          withdrawal: cash.expectedBalanceBrl !== undefined,
        }
      : null,
  );
  const exact = funds?.difference === "0.00";
  const months = new Set(
    [...draft.orders, cash]
      .map((line) => line?.receipt?.date.slice(0, 7))
      .filter(Boolean),
  );
  return (
    <div className="space-y-3 rounded-xl border bg-muted/25 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">
          <Trans id="contribute.receiptTitle">This checklist’s receipts</Trans>
        </h3>
        {children}
      </div>
      {funds ? (
        <>
          <dl className="grid grid-cols-1 gap-3 text-sm tabular-nums sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">
                <Trans id="contribute.freshPlan">Planned new money</Trans>
              </dt>
              <dd className="mt-1 font-medium">
                {formatMoney(draft.amount, currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                <Trans id="contribute.paidTotal">Purchases with fees</Trans>
              </dt>
              <dd className="mt-1 font-medium">
                {formatMoney(funds.purchases, currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                <Trans id="contribute.cashDelta">Cash movement</Trans>
              </dt>
              <dd className="mt-1 font-medium">
                {cash
                  ? formatSignedMoney(funds.cash, currency)
                  : formatMoney("0", currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                <Trans id="contribute.confirmedNet">Net confirmed</Trans>
              </dt>
              <dd className="mt-1 font-semibold">
                {formatMoney(funds.net, currency)}
              </dd>
            </div>
          </dl>
          <p
            role="status"
            className={exact ? "text-muted-foreground" : "text-caution"}
          >
            {exact ? (
              <Trans id="contribute.receiptsMatch">
                The confirmations add up to the planned amount.
              </Trans>
            ) : (
              <Trans id="contribute.receiptsDiffer">
                Difference from the plan{" "}
                {formatSignedMoney(funds.difference, currency)}. Check the
                receipts and cash movement before making another deposit.
              </Trans>
            )}
          </p>
          {months.size > 1 && (
            <p className="text-xs text-muted-foreground">
              <Trans id="contribute.multiMonth">
                These receipts span several months. Each month counts only its
                own entries.
              </Trans>
            </p>
          )}
        </>
      ) : (
        <p className="text-muted-foreground">
          <Trans id="contribute.incompleteReceipts">
            A skipped item, a separate update or missing exchange rate leaves
            this total unknown. Check the month against your statement.
          </Trans>
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        <Trans id="contribute.receiptScope">
          This summary uses the amounts confirmed here. It does not reflect
          later edits, reversals or other transactions.
        </Trans>
      </p>
    </div>
  );
}
