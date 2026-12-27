import { useState } from "react";
import { toast } from "sonner";
import type { portfolioQueryInput } from "./allocation-query";
import { trpc } from "./api";
import { queryErrorMessage } from "./trpcErrors";

/** Share the exact refreshed snapshot between allocation and contribution. */
export function useRefreshQuotes(
  input: ReturnType<typeof portfolioQueryInput>,
) {
  const utils = trpc.useUtils();
  const [isRefreshingQuotes, setRefreshing] = useState(false);
  const [refreshFailed, setFailed] = useState(false);

  async function refreshQuotes() {
    if (isRefreshingQuotes) return;
    setRefreshing(true);
    setFailed(false);
    try {
      const refreshed = await utils.allocation.list.fetch(
        { ...input, forceRefresh: true },
        { staleTime: 0, retry: false },
      );
      await utils.allocation.list.cancel(input);
      utils.allocation.list.setData(input, refreshed);
    } catch (error) {
      setFailed(true);
      toast.error(queryErrorMessage(error));
    } finally {
      setRefreshing(false);
    }
  }

  return { isRefreshingQuotes, refreshQuotes, refreshFailed };
}
