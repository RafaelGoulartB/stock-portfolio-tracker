import { toast } from "sonner";
import type { usePortfolioQueryInput } from "@/lib/allocation-query";
import {
  findReview,
  removeReviewFromList,
  restoreReviewInList,
  reviewFromUpsertInput,
  upsertReviewInList,
} from "@/lib/allocation-review-cache";
import { trpc } from "@/lib/api";
import { queryErrorMessage } from "@/lib/trpcErrors";

/**
 * Saves and clears quarterly reviews. The edited cell changes at once and
 * rolls back alone if the server refuses it; the scores that depend on it
 * arrive with the refetch that follows every write.
 */
export function useReviewMutations(
  queryInput: ReturnType<typeof usePortfolioQueryInput>,
) {
  const utils = trpc.useUtils();

  async function currentReview(ticker: string, period: string) {
    await utils.allocation.list.cancel(queryInput);

    return findReview(
      utils.allocation.list.getData(queryInput),
      ticker,
      period,
    );
  }

  function rollback(
    error: unknown,
    input: { ticker: string; period: string },
    context: { previous: ReturnType<typeof findReview> } | undefined,
  ) {
    utils.allocation.list.setData(queryInput, (current) =>
      restoreReviewInList(
        current,
        input.ticker,
        input.period,
        context?.previous,
      ),
    );
    toast.error(queryErrorMessage(error));
  }

  function refresh() {
    void utils.allocation.list.invalidate();
    void utils.allocation.history.invalidate();
  }

  const upsertReview = trpc.allocation.upsertReview.useMutation({
    onMutate: async (input) => {
      const previous = await currentReview(input.ticker, input.period);

      utils.allocation.list.setData(queryInput, (current) =>
        upsertReviewInList(
          current,
          input.ticker,
          reviewFromUpsertInput(input, previous),
        ),
      );

      return { previous };
    },
    onError: rollback,
    onSettled: refresh,
  });
  const removeReview = trpc.allocation.removeReview.useMutation({
    onMutate: async (input) => {
      const previous = await currentReview(input.ticker, input.period);

      utils.allocation.list.setData(queryInput, (current) =>
        removeReviewFromList(current, input.ticker, input.period),
      );

      return { previous };
    },
    onError: rollback,
    onSettled: refresh,
  });

  return { upsertReview, removeReview };
}
