import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { Check, CircleCheck, Wallet } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatMoney, formatTradeDate } from "@/lib/format";
import { queryErrorMessage } from "@/lib/trpcErrors";
import { usePortfolioRefresh } from "@/lib/use-portfolio-refresh";
import {
  type ContributionDraft,
  type DraftStatus,
  isDraftSettled,
} from "./draft";
import { RecordOrder } from "./record-order";

/** Adds the kept part of the contribution to the account's cash balance. */
function ReserveLine({
  reserve,
  displayCurrency,
  queryInput,
  isPending,
  onStatus,
}: {
  reserve: NonNullable<ContributionDraft["reserve"]>;
  displayCurrency: "BRL" | "USD";
  queryInput: ReturnType<typeof usePortfolioQueryInput>;
  /** False once another tab recorded it. */
  isPending: () => boolean;
  onStatus: (status: DraftStatus) => void;
}) {
  const { i18n } = useLingui();
  const refresh = usePortfolioRefresh();
  const fx = trpc.allocation.list.useQuery(queryInput, {
    select: (data) => data.fx.usdBrlRate,
  });
  // Cash has no ledger to tell a repeat apart, and `isPending` only disables
  // the button on the next render.
  const sending = useRef(false);
  const addCash = trpc.allocation.addCash.useMutation({
    onSuccess: async () => {
      toast.success(
        i18n._(
          t({ id: "contribute.reserveRecorded", message: "Cash updated" }),
        ),
      );
      onStatus("recorded");
      await refresh();
    },
    onError: (error) => toast.error(queryErrorMessage(error)),
  });
  const amount = formatMoney(reserve.amount, displayCurrency);

  return (
    <li className="flex flex-wrap items-center gap-3 py-4 first:pt-0 last:pb-0">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-background">
        <Wallet className="size-3.5 text-muted-foreground" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          <Trans id="contribute.reserveTitle">Keep in cash</Trans>
        </p>
        <p className="text-xs text-muted-foreground tabular-nums">
          <Trans id="contribute.reservePlanned">
            Planned: {amount} added to your cash balance
          </Trans>
        </p>
      </div>
      {reserve.status === "recorded" ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <Check className="size-4 text-gain" aria-hidden="true" />
          <Trans id="contribute.statusRecorded">Recorded</Trans>
        </span>
      ) : reserve.status === "skipped" ? (
        <span className="text-sm text-muted-foreground">
          <Trans id="contribute.statusSkipped">Skipped</Trans>
        </span>
      ) : (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={addCash.isPending}
            onClick={() => onStatus("skipped")}
          >
            <Trans id="contribute.skip">Skip</Trans>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={
              addCash.isPending || (displayCurrency === "USD" && !fx.data)
            }
            onClick={() => {
              if (sending.current || !isPending()) return;
              sending.current = true;
              addCash.mutate(
                {
                  amount: reserve.amount,
                  displayCurrency,
                  usdBrlRate: fx.data ?? undefined,
                },
                {
                  onSettled: () => {
                    sending.current = false;
                  },
                },
              );
            }}
          >
            <Trans id="contribute.reserveAction">Add to cash</Trans>
          </Button>
        </div>
      )}
    </li>
  );
}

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
  /** `line` is an order id, or `reserve`. */
  onStatus: (line: string, status: DraftStatus) => void;
  onClose: () => void;
}) {
  const refresh = usePortfolioRefresh();
  const settled = isDraftSettled(draft);
  const total = draft.orders.length + (draft.reserve ? 1 : 0);
  const pending =
    draft.orders.filter((order) => order.status === "pending").length +
    (draft.reserve?.status === "pending" ? 1 : 0);
  const doneCount = total - pending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            {settled ? (
              <span className="flex items-center gap-2">
                <CircleCheck className="size-5 text-gain" aria-hidden="true" />
                <Trans id="contribute.settledTitle">Contribution done</Trans>
              </span>
            ) : (
              <Trans id="contribute.checklistTitle">
                Place the orders at your broker
              </Trans>
            )}
          </h2>
        </CardTitle>
        <CardDescription>
          {settled ? (
            <Trans id="contribute.settledDescription">
              Every line is settled and your portfolio is up to date.
            </Trans>
          ) : (
            <Trans id="contribute.checklistDescription">
              Plan of {formatMoney(draft.amount, draft.displayCurrency)} from{" "}
              {formatTradeDate(draft.createdAt)}. After each purchase, record
              the quantity and price you got: {doneCount} of {total} settled.
            </Trans>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <ul className="divide-y">
          {draft.orders.map((order) => (
            <RecordOrder
              key={order.id}
              order={order}
              displayCurrency={draft.displayCurrency}
              onSkip={() => onStatus(order.id, "skipped")}
              onRecorded={async () => {
                onStatus(order.id, "recorded");
                await refresh();
              }}
            />
          ))}
          {draft.reserve ? (
            <ReserveLine
              reserve={draft.reserve}
              displayCurrency={draft.displayCurrency}
              queryInput={queryInput}
              isPending={() => isPending("reserve")}
              onStatus={(status) => onStatus("reserve", status)}
            />
          ) : null}
        </ul>
        <div className="flex justify-end border-t pt-4">
          <Button
            type="button"
            size="sm"
            variant={settled ? "default" : "ghost"}
            onClick={onClose}
          >
            {settled ? (
              <Trans id="contribute.finish">Plan another contribution</Trans>
            ) : (
              <Trans id="contribute.abandon">Discard this plan</Trans>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
