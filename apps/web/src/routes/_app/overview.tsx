import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type { NextStep } from "@portifolio-tracker/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChartNoAxesCombined, Plus, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AgendaCard } from "@/components/overview/agenda-card";
import { ContributeCard } from "@/components/overview/contribute-card";
import { ExposureCard } from "@/components/overview/exposure-card";
import { HeadlineStrip } from "@/components/overview/headline-strip";
import { MoversCard } from "@/components/overview/movers-card";
import { NextStepsCard } from "@/components/overview/next-steps-card";
import {
  ErrorCard,
  PerformanceSkeleton,
} from "@/components/performance/performance-primitives";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatTradeDate } from "@/lib/format";
import { ledgerToday } from "@/lib/ledger-day";
import { prefetchPortfolio, trpcQueryUtils } from "@/lib/route-prefetch";
import { isFxRateRequired, queryErrorMessage } from "@/lib/trpcErrors";
import { cn } from "@/lib/utils";
import { nextSteps } from "../../../../api/src/domain/next-steps";

/** The results calendar moves in days, not minutes. */
const RESULTS_FRESH_MS = 30 * 60 * 1_000;

/** Dividends change with an announcement, not with the market. */
const INCOME_FRESH_MS = 6 * 60 * 60 * 1_000;

export const Route = createFileRoute("/_app/overview")({
  loader: ({ preload }) =>
    prefetchPortfolio(preload, (input) => [
      trpcQueryUtils.allocation.list.prefetch(input),
      trpcQueryUtils.goals.overview.prefetch(input),
      trpcQueryUtils.allocation.nextResults.prefetch(undefined, {
        staleTime: RESULTS_FRESH_MS,
      }),
    ]),
  component: OverviewPage,
});

function OverviewPage() {
  // Subscribes the page to locale changes for the `Intl` output below.
  useLingui();
  const { user } = Route.useRouteContext();
  const input = usePortfolioQueryInput();
  const utils = trpc.useUtils();
  const [refreshing, setRefreshing] = useState(false);
  const allocation = trpc.allocation.list.useQuery(input);
  // A new visit starts with the long-term plan. Only fetch the daily
  // comparison when the investor explicitly asks for it.
  const [showDaily, setShowDaily] = useState(false);
  const daily = trpc.positions.daily.useQuery(input, { enabled: showDaily });
  const goals = trpc.goals.overview.useQuery(input);
  const results = trpc.allocation.nextResults.useQuery(undefined, {
    staleTime: RESULTS_FRESH_MS,
  });
  // Yahoo alone: the home page must not spend the Alpha Vantage daily quota.
  const dividends = trpc.dividends.history.useQuery(
    {
      source: "yahoo",
      years: 1,
      displayCurrency: input.displayCurrency,
      fxSource: input.fxSource,
      manualRate: input.manualRate,
    },
    { staleTime: INCOME_FRESH_MS },
  );
  const today = ledgerToday();
  const data = allocation.data;

  const partialBook =
    data?.rows.some((row) => row.hasPosition && row.marketValue === null) ??
    false;
  const partialIncome =
    !!dividends.data &&
    (dividends.data.provider.missing.length > 0 ||
      dividends.data.summary.unconvertedEvents > 0);
  const steps = useMemo<NextStep[] | null>(() => {
    // Waiting for every source keeps the list from reordering as they land.
    if (!data || goals.isPending || results.isPending) return null;

    return nextSteps({
      rows: data.rows,
      nextResults: results.data?.results ?? null,
      hasGoal: goals.data && !goals.isError ? goals.data.goal !== null : null,
      today,
    });
  }, [
    data,
    goals.data,
    goals.isPending,
    goals.isError,
    results.data,
    results.isPending,
    today,
  ]);

  async function refresh() {
    setRefreshing(true);
    try {
      // The forced read refreshes the provider cache the others then share.
      const refreshed = await utils.allocation.list.fetch(
        { ...input, forceRefresh: true },
        { staleTime: 0 },
      );
      utils.allocation.list.setData(input, refreshed);
      await Promise.all([
        utils.positions.daily.invalidate(),
        utils.goals.overview.invalidate(),
      ]);
    } catch (error) {
      toast.error(queryErrorMessage(error));
    } finally {
      setRefreshing(false);
    }
  }

  const missingManualRate =
    !!allocation.error &&
    isFxRateRequired(allocation.error) &&
    input.fxSource === "manual" &&
    !input.manualRate;
  const empty =
    data !== undefined &&
    data.summary.investedAssets === 0 &&
    data.summary.watchOnlyAssets === 0;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            <Trans id="overview.title">Overview</Trans>
          </h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            <Trans id="overview.subtitle">
              Your portfolio on {formatTradeDate(today)} and what deserves your
              attention.
            </Trans>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={showDaily ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setShowDaily(!showDaily)}
            aria-pressed={showDaily}
          >
            <ChartNoAxesCombined aria-hidden="true" />
            <Trans id="overview.showDay">Daily changes</Trans>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={refreshing || allocation.isFetching}
          >
            <RefreshCw
              className={cn(
                "size-4",
                (refreshing || allocation.isFetching) && "animate-spin",
              )}
              aria-hidden="true"
            />
            <Trans id="quotes.refresh">Refresh quotes</Trans>
          </Button>
        </div>
      </header>

      {allocation.isPending ? <PerformanceSkeleton /> : null}

      {missingManualRate ? (
        <ErrorCard>
          <Trans id="goals.manualRateMissing">
            Set a manual USD/BRL rate in the settings to consolidate the
            portfolio.
          </Trans>
        </ErrorCard>
      ) : allocation.error ? (
        <ErrorCard>{queryErrorMessage(allocation.error)}</ErrorCard>
      ) : null}

      {empty ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
            <div className="max-w-md space-y-1">
              <h2 className="font-medium">
                <Trans id="overview.emptyTitle">Start with what you own</Trans>
              </h2>
              <p className="text-sm text-muted-foreground">
                <Trans id="overview.emptyDescription">
                  Register your trades or import a broker note. Then set a
                  target for each asset and this page tells you what to do next.
                </Trans>
              </p>
            </div>
            <Button asChild size="sm">
              <Link to="/transactions">
                <Plus aria-hidden="true" />
                <Trans id="positions.registerTrade">Register a trade</Trans>
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : data ? (
        <>
          <HeadlineStrip
            summary={data.summary}
            partialBook={partialBook}
            partialIncome={partialIncome}
            showDaily={showDaily}
            daily={daily.isError ? undefined : daily.data}
            dailyFailed={daily.isError}
            income={dividends.isError ? undefined : dividends.data?.income}
            incomeFailed={dividends.isError}
            goals={goals.isError ? undefined : goals.data}
            goalsFailed={goals.isError}
          />
          <ContributeCard
            key={`${user.id}-${data.summary.displayCurrency}`}
            userId={user.id}
            currency={data.summary.displayCurrency}
            goals={goals.isError ? undefined : goals.data}
          />
          <NextStepsCard
            steps={steps}
            incomplete={
              goals.isError ||
              results.isError ||
              !!goals.data?.contributions.currentMonthIncomplete
            }
          />
          <div
            className={cn(
              "grid items-stretch gap-5 lg:grid-cols-2",
              showDaily && "xl:grid-cols-3",
            )}
          >
            <ExposureCard rows={data.rows} />
            <AgendaCard
              rows={data.rows}
              results={results.data?.results ?? null}
              failed={results.isError}
            />
            {showDaily ? (
              <MoversCard daily={daily.data} failed={daily.isError} />
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
