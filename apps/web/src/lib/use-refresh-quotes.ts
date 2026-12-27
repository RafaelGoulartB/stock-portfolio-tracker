import { useState } from "react";
import { toast } from "sonner";
import type { portfolioQueryInput } from "./allocation-query";
import { trpc } from "./api";
import { queryErrorMessage } from "./trpcErrors";

/** A spot refresh updates current weights, including in other display currencies.
 * Inactive screens refetch only on their next visit. The initiating screen
 * installs the fresh result directly in the exact input key.
 */
export async function refreshLiveWeights(
  utils: ReturnType<typeof trpc.useUtils>,
  source: "positions" | "daily" | "allocation",
) {
  const markOnly = { refetchType: "none" as const };
  await Promise.all([
    utils.risk.invalidate(),
    utils.goals.overview.invalidate(),
    utils.allocation.list.invalidate(
      undefined,
      source === "allocation" ? markOnly : undefined,
    ),
    utils.positions.list.invalidate(
      undefined,
      source === "positions" ? markOnly : undefined,
    ),
    utils.positions.daily.invalidate(
      undefined,
      source === "daily" ? markOnly : undefined,
    ),
    utils.positions.finder.invalidate(),
    utils.positions.finderWindows.invalidate(),
  ]);
}

/** Share the exact refreshed snapshot between allocation, overview and contribution. */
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
      await refreshLiveWeights(utils, "allocation");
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
