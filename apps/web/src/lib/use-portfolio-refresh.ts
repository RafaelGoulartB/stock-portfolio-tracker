import { trpc } from "@/lib/api";

/**
 * Drops every cached screen a change in the ledger can affect. One list, so
 * a new way to record trades cannot leave a screen showing the old book.
 */
export function usePortfolioRefresh() {
  const utils = trpc.useUtils();

  return async function refresh() {
    await Promise.all([
      utils.transactions.invalidate(),
      utils.positions.invalidate(),
      // Asset detail shows the newest trade; watch-only finder rows and the
      // categories screen both depend on which tickers are held.
      utils.allocation.list.invalidate(),
      utils.allocation.cashHistory.invalidate(),
      utils.allocation.history.invalidate(),
      utils.allocation.finder.invalidate(),
      utils.categories.list.invalidate(),
      utils.performance.invalidate(),
      utils.risk.invalidate(),
      utils.dividends.history.invalidate(),
      utils.goals.overview.invalidate(),
      utils.brokerNotes.list.invalidate(),
      utils.brokerNotes.get.invalidate(),
      utils.data.summary.invalidate(),
      utils.incomeTax.invalidate(),
    ]);
  };
}
