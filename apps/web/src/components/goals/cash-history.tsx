import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { History } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/api";
import { formatSignedMoney, formatTradeDate } from "@/lib/format";
import { cashErrorMessage, queryErrorMessage } from "@/lib/trpcErrors";
import { usePortfolioRefresh } from "@/lib/use-portfolio-refresh";

function Entries() {
  const { i18n } = useLingui();
  const [page, setPage] = useState(0);
  const [confirm, setConfirm] = useState<string | null>(null);
  const history = trpc.allocation.cashHistory.useQuery({ page });
  const refresh = usePortfolioRefresh();
  const reverse = trpc.allocation.reverseCash.useMutation({
    onSuccess: async () => {
      setConfirm(null);
      await refresh();
      toast.success(
        i18n._(
          t({ id: "cashHistory.success", message: "Cash movement reversed" }),
        ),
      );
    },
    onError: (error) => toast.error(cashErrorMessage(error)),
  });
  if (history.error)
    return <p role="alert">{queryErrorMessage(history.error)}</p>;
  if (!history.data)
    return (
      <p role="status">
        <Trans id="cashHistory.loading">Loading cash movements…</Trans>
      </p>
    );
  return (
    <>
      {history.data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <Trans id="cashHistory.empty">
            No cash movements recorded from a contribution yet.
          </Trans>
        </p>
      ) : null}
      <ul className="divide-y text-sm">
        {history.data.items.map((row) => (
          <li key={row.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium tabular-nums">
                  {formatSignedMoney(row.amountBrl, "BRL")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatTradeDate(row.appliedOn)} ·{" "}
                  {row.amountBrl.startsWith("-") ? (
                    <Trans id="cashHistory.debit">
                      Cash used for purchases
                    </Trans>
                  ) : (
                    <Trans id="cashHistory.credit">Added to cash</Trans>
                  )}
                </p>
              </div>
              {row.reversed ? (
                <span className="text-xs text-muted-foreground">
                  <Trans id="cashHistory.void">Reversed</Trans>
                </span>
              ) : confirm === row.id ? null : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={reverse.isPending}
                  onClick={() => setConfirm(row.id)}
                >
                  <Trans id="cashHistory.undo">Reverse</Trans>
                </Button>
              )}
            </div>
            {confirm === row.id && !row.reversed ? (
              <div className="mt-2 space-y-2 rounded-lg bg-muted px-3 py-2">
                <p>
                  <Trans id="cashHistory.explain">
                    Reverse this change to the current balance and remove it
                    from the monthly total? Trades stay as recorded.
                  </Trans>
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={reverse.isPending}
                    onClick={() => setConfirm(null)}
                  >
                    <Trans id="common.cancel">Cancel</Trans>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={reverse.isPending}
                    onClick={() => reverse.mutate({ id: row.id })}
                  >
                    <Trans id="cashHistory.confirm">Confirm reversal</Trans>
                  </Button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {page > 0 || history.data.more ? (
        <div className="flex justify-between">
          <Button
            type="button"
            size="sm"
            disabled={page === 0 || reverse.isPending}
            variant="outline"
            onClick={() => {
              setPage(page - 1);
              setConfirm(null);
            }}
          >
            <Trans id="cashHistory.newer">Newer</Trans>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!history.data.more || reverse.isPending}
            variant="outline"
            onClick={() => {
              setPage(page + 1);
              setConfirm(null);
            }}
          >
            <Trans id="cashHistory.older">Older</Trans>
          </Button>
        </div>
      ) : null}
    </>
  );
}

export function CashHistory() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <History aria-hidden="true" />
          <Trans id="cashHistory.title">Cash movements</Trans>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <Trans id="cashHistory.title">Cash movements</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans id="cashHistory.description">
              Only cash confirmed on contribution checklists, shown in BRL.
              Direct balance edits are excluded.
            </Trans>
          </DialogDescription>
        </DialogHeader>
        <Entries />
      </DialogContent>
    </Dialog>
  );
}
