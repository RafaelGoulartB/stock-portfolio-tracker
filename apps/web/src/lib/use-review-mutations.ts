import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { toast } from "sonner";
import type { usePortfolioQueryInput } from "@/lib/allocation-query";
import {
  removeReviewFromList,
  upsertReviewInList,
} from "@/lib/allocation-review-cache";
import { trpc } from "@/lib/api";

/**
 * Changing a grade can move the review queue and unmount its editor.
 * Publish only confirmed edits. A rejected write must leave the draft open.
 */
export function useReviewMutations(
  queryInput: ReturnType<typeof usePortfolioQueryInput>,
) {
  const { i18n } = useLingui();
  const utils = trpc.useUtils();
  const onError = () =>
    toast.error(
      i18n._(
        t({
          id: "reviews.failedWrite",
          message:
            "Could not confirm the review change. Check your connection and try again.",
        }),
      ),
    );

  function refresh() {
    void utils.allocation.list.invalidate();
    void utils.allocation.history.invalidate();
    void utils.data.summary.invalidate();
  }

  const upsertReview = trpc.allocation.upsertReview.useMutation({
    onSuccess: async (saved) => {
      await utils.allocation.list.cancel(queryInput);
      if (saved) {
        const { ticker, ...review } = saved;
        toast.success(
          i18n._(
            t({ id: "reviews.saved", message: `Review saved for ${ticker}` }),
          ),
        );
        utils.allocation.list.setData(queryInput, (current) =>
          upsertReviewInList(current, ticker, review),
        );
      }
      refresh();
    },
    onError,
  });
  const removeReview = trpc.allocation.removeReview.useMutation({
    onSuccess: async ({ ticker, period }) => {
      await utils.allocation.list.cancel(queryInput);
      toast.success(
        i18n._(
          t({ id: "reviews.removed", message: `Review removed for ${ticker}` }),
        ),
      );
      utils.allocation.list.setData(queryInput, (current) =>
        removeReviewFromList(current, ticker, period),
      );
      refresh();
    },
    onError,
  });

  return { upsertReview, removeReview };
}
