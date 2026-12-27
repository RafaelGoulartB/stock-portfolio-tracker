import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { createFileRoute } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import {
  EmptyState,
  ErrorCard,
  PerformanceSkeleton,
} from "@/components/performance/performance-primitives";
import { DriversCard } from "@/components/risk/drivers-card";
import { ExcludedList } from "@/components/risk/excluded-list";
import { FallCard } from "@/components/risk/fall-card";
import { RiskMethod } from "@/components/risk/method";
import { StressCard } from "@/components/risk/stress-card";
import { SwingStrip } from "@/components/risk/swing-strip";
import { TogetherCard } from "@/components/risk/together-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { prefetchPortfolio, trpcQueryUtils } from "@/lib/route-prefetch";
import { isFxRateRequired, queryErrorMessage } from "@/lib/trpcErrors";
import { cn } from "@/lib/utils";

/** Two years of weekly closes only change when a week ends. */
const RISK_FRESH_MS = 30 * 60 * 1_000;

export const Route = createFileRoute("/_app/risk")({
  loader: ({ preload }) =>
    prefetchPortfolio(preload, (input) => [
      trpcQueryUtils.risk.overview.prefetch(input, {
        staleTime: RISK_FRESH_MS,
      }),
      trpcQueryUtils.categories.list.prefetch(),
    ]),
  component: RiskPage,
});

function RiskPage() {
  // Subscribes the page to locale changes for the `Intl` output below.
  useLingui();
  const input = usePortfolioQueryInput();
  const risk = trpc.risk.overview.useQuery(input, {
    staleTime: RISK_FRESH_MS,
  });
  const data = risk.isError ? undefined : risk.data;
  const missingManualRate =
    !!risk.error &&
    isFxRateRequired(risk.error) &&
    input.fxSource === "manual" &&
    !input.manualRate;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            <Trans id="risk.title">Risk</Trans>
          </h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            <Trans id="risk.historySubtitle">
              See how today’s positions would have moved together at past prices
              and how they react to hypothetical shocks.
            </Trans>
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void risk.refetch()}
          disabled={risk.isFetching}
        >
          <RefreshCw
            className={cn("size-4", risk.isFetching && "animate-spin")}
            aria-hidden="true"
          />
          <Trans id="performance.refresh">Refresh</Trans>
        </Button>
      </header>

      {risk.isPending ? <PerformanceSkeleton /> : null}

      {missingManualRate ? (
        <ErrorCard>
          <Trans id="goals.manualRateMissing">
            Set a manual USD/BRL rate in the settings to consolidate the
            portfolio.
          </Trans>
        </ErrorCard>
      ) : risk.error ? (
        <ErrorCard>{queryErrorMessage(risk.error)}</ErrorCard>
      ) : null}

      {data?.status === "empty" ? <EmptyState /> : null}

      {data?.status === "manual_quotes" ? (
        <Notice>
          <Trans id="risk.manualQuotes">
            Risk needs past market prices, and manual prices have none. Choose a
            market price source in the settings to see this page.
          </Trans>
        </Notice>
      ) : null}

      {data?.status === "unmeasured" ? (
        <Notice>
          <Trans id="risk.unmeasured">
            None of your holdings has the two years of prices this page needs,
            or the price source is unavailable right now.
          </Trans>
          <ExcludedList excluded={data.excluded} />
        </Notice>
      ) : null}

      {data?.status === "ok" ? (
        <>
          <FallCard data={data} measurement={data.measurement} />
          <SwingStrip
            measurement={data.measurement}
            currency={data.displayCurrency}
          />
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <DriversCard measurement={data.measurement} />
            <TogetherCard measurement={data.measurement} />
          </div>
          <StressCard
            measurement={data.measurement}
            currency={data.displayCurrency}
          />
          <RiskMethod measurement={data.measurement} />
        </>
      ) : null}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardContent className="space-y-2 text-sm text-muted-foreground">
        {children}
      </CardContent>
    </Card>
  );
}
