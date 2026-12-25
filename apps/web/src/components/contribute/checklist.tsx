import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { Check, CircleCheck, Wallet } from "lucide-react";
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
  cashValue,
  queryInput,
  onStatus,
}: {
  reserve: NonNullable<ContributionDraft["reserve"]>;
  displayCurrency: "BRL" | "USD";
  /** Today's cash in the display currency, `null` while it is loading. */
  cashValue: string | null;
  queryInput: ReturnType<typeof usePortfolioQueryInput>;
  onStatus: (status: DraftStatus) => void;
}) {
  const { i18n } = useLingui();
  const refresh = usePortfolioRefresh();
  const fx = trpc.allocation.list.useQuery(queryInput, {
    select: (data) => data.fx.usdBrlRate,
  });
  const setCash = trpc.allocation.setCashBalance.useMutation({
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
            disabled={setCash.isPending}
            onClick={() => onStatus("skipped")}
          >
            <Trans id="contribute.skip">Skip</Trans>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={setCash.isPending || cashValue === null}
            onClick={() => {
              if (cashValue === null) return;
              setCash.mutate({
                marketValue: addMoney(cashValue, reserve.amount),
                displayCurrency,
                usdBrlRate: fx.data ?? undefined,
              });
            }}
          >
            <Trans id="contribute.reserveAction">Add to cash</Trans>
          </Button>
        </div>
      )}
    </li>
  );
}

/** Exact sum of two cent-precision amounts. */
export function addMoney(a: string, b: string): string {
  const cents = (value: string) => {
    const [whole = "0", fraction = ""] = value.split(".");
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
  };
  const total = cents(a) + cents(b);

  return `${total / 100n}.${String(total % 100n).padStart(2, "0")}`;
}

/** The frozen plan, ticked off as each order is filled at the broker. */
export function ContributionChecklist({
  draft,
  cashValue,
  queryInput,
  onChange,
  onClose,
}: {
  draft: ContributionDraft;
  cashValue: string | null;
  queryInput: ReturnType<typeof usePortfolioQueryInput>;
  onChange: (draft: ContributionDraft) => void;
  onClose: () => void;
}) {
  const refresh = usePortfolioRefresh();
  const settled = isDraftSettled(draft);
  const total = draft.orders.length + (draft.reserve ? 1 : 0);
  const pending =
    draft.orders.filter((order) => order.status === "pending").length +
    (draft.reserve?.status === "pending" ? 1 : 0);
  const doneCount = total - pending;

  function setOrder(ticker: string, status: DraftStatus) {
    onChange({
      ...draft,
      orders: draft.orders.map((order) =>
        order.ticker === ticker ? { ...order, status } : order,
      ),
    });
  }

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
              key={order.ticker}
              order={order}
              displayCurrency={draft.displayCurrency}
              onSkip={() => setOrder(order.ticker, "skipped")}
              onRecorded={async () => {
                setOrder(order.ticker, "recorded");
                await refresh();
              }}
            />
          ))}
          {draft.reserve ? (
            <ReserveLine
              reserve={draft.reserve}
              displayCurrency={draft.displayCurrency}
              cashValue={cashValue}
              queryInput={queryInput}
              onStatus={(status) => {
                if (draft.reserve) {
                  onChange({
                    ...draft,
                    reserve: { ...draft.reserve, status },
                  });
                }
              }}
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
