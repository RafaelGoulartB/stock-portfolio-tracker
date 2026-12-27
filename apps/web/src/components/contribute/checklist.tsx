import { Trans } from "@lingui/react/macro";
import { useIsMutating } from "@tanstack/react-query";
import { getMutationKey } from "@trpc/react-query";
import { CircleCheck } from "lucide-react";
import { StatementDialog } from "@/components/goals/statement-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import type { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatMoney, formatTradeDate } from "@/lib/format";
import { usePortfolioRefresh } from "@/lib/use-portfolio-refresh";
import { reconcileCash } from "../../../../api/src/domain/contribution";
import { CashLine } from "./cash-line";
import {
  type ContributionDraft,
  type DraftReceipt,
  type DraftStatus,
  isDraftSettled,
} from "./draft";
import { FundingReceipt } from "./funding-receipt";
import { RecordOrder } from "./record-order";

/** The frozen plan, ticked off as each order is filled at the broker. */
export function ContributionChecklist({
  draft,
  queryInput,
  isPending,
  onStatus,
  onClose,
}: {
  draft: ContributionDraft;
  queryInput: ReturnType<typeof usePortfolioQueryInput>;
  isPending: (line: string) => boolean;
  onStatus: (line: string, status: DraftStatus, receipt?: DraftReceipt) => void;
  onClose: () => void;
}) {
  const refresh = usePortfolioRefresh();
  const settled = isDraftSettled(draft);
  const saving =
    useIsMutating({ mutationKey: getMutationKey(trpc.transactions.create) }) +
      useIsMutating({ mutationKey: getMutationKey(trpc.allocation.addCash) }) +
      useIsMutating({
        mutationKey: getMutationKey(trpc.allocation.reuseCash),
      }) >
    0;
  const goals = trpc.goals.overview.useQuery(queryInput, {
    enabled: settled && !saving,
  });
  const total = draft.orders.length + (draft.cash ? 1 : 0);
  const pending =
    draft.orders.filter((order) => order.status === "pending").length +
    (draft.cash?.status === "pending" ? 1 : 0);
  const doneCount = total - pending;
  const skipped =
    draft.orders.filter((order) => order.status === "skipped").length +
    (draft.cash?.status === "skipped" ? 1 : 0);
  const recorded = doneCount - skipped;
  const cash = draft.cash;
  const receipts = draft.orders.map((order) =>
    order.status === "recorded" ? (order.receipt?.displayAmount ?? null) : null,
  );
  const funds = reconcileCash(
    draft.amount,
    receipts,
    cash?.expectedBalanceBrl !== undefined ? cash.amount : null,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            {settled ? (
              <span className="flex items-center gap-2">
                <CircleCheck className="size-5 text-gain" aria-hidden="true" />
                <Trans id="contribute.finished">Checklist complete</Trans>
              </span>
            ) : (
              <Trans id="contribute.checklistReview">
                Check and record your investments
              </Trans>
            )}
          </h2>
        </CardTitle>
        <CardDescription>
          {settled ? (
            <Trans id="contribute.finishedCounts">
              You confirmed {recorded} and skipped {skipped}. Skipped items did
              not change your portfolio.
            </Trans>
          ) : (
            <Trans id="contribute.planProgress">
              Plan from {formatTradeDate(draft.createdAt)} with{" "}
              {formatMoney(draft.amount, draft.displayCurrency)} in new money.
              Confirm only completed transactions. {doneCount} of {total} items
              reviewed.
            </Trans>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {settled ? (
          <FundingReceipt draft={draft} receipts={receipts}>
            {!saving && goals.data && !goals.isError && !goals.isFetching ? (
              <StatementDialog overview={goals.data} />
            ) : null}
          </FundingReceipt>
        ) : null}
        <ul className="divide-y">
          {draft.orders.map((order) => (
            <RecordOrder
              key={order.id}
              order={order}
              displayCurrency={draft.displayCurrency}
              isPending={() => isPending(order.id)}
              onSkip={() => onStatus(order.id, "skipped")}
              onUndoSkip={() => onStatus(order.id, "pending")}
              onRecorded={async (receipt) => {
                onStatus(order.id, "recorded", receipt);
                await refresh();
              }}
            />
          ))}
          {cash ? (
            <CashLine
              key={cash.id}
              cash={cash}
              funds={funds}
              displayCurrency={draft.displayCurrency}
              queryInput={queryInput}
              isPending={() => isPending(cash.id)}
              onStatus={(status, receipt) => onStatus(cash.id, status, receipt)}
            />
          ) : null}
        </ul>
        {!settled && funds && Number(funds.shortfall) > 0 ? (
          <p
            role="alert"
            className="rounded-lg border border-caution/40 p-3 text-sm"
          >
            <Trans id="contribute.shortfall">
              Recorded purchases exceed the available amount by{" "}
              {formatMoney(funds.shortfall, draft.displayCurrency)}. Check the
              amounts and how you funded the difference.
            </Trans>
          </p>
        ) : null}
        <div className="flex justify-end border-t pt-4">
          {settled ? (
            <Button type="button" size="sm" disabled={saving} onClick={onClose}>
              <Trans id="contribute.finish">Plan another contribution</Trans>
            </Button>
          ) : (
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                >
                  <Trans id="contribute.abandon">Discard this plan</Trans>
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    <Trans id="contribute.discardTitle">
                      Discard the unfinished checklist?
                    </Trans>
                  </DialogTitle>
                  <DialogDescription>
                    <Trans id="contribute.discardHint">
                      This removes the pending list and unsaved entries in this
                      browser. Confirmed purchases and cash movements stay in
                      your portfolio.
                    </Trans>
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button type="button" variant="outline">
                      <Trans id="contribute.keep">Keep checklist</Trans>
                    </Button>
                  </DialogClose>
                  <Button
                    type="button"
                    disabled={saving}
                    variant="destructive"
                    onClick={onClose}
                  >
                    <Trans id="contribute.discardOnly">Discard checklist</Trans>
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
