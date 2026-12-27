import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type AssetClass,
  PERFORMANCE_WINDOWS,
  type PerformanceWindow,
} from "@portifolio-tracker/shared";
import { createFileRoute } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { BenchmarkCard } from "@/components/performance/benchmark-card";
import { CategoriesCard } from "@/components/performance/categories-card";
import { ContributorsCard } from "@/components/performance/contributors-card";
import { EvolutionCard } from "@/components/performance/evolution-card";
import {
  HistoryCoverage,
  hasPriceGaps,
  MeasurementPeriod,
} from "@/components/performance/measurement-period";
import { MonthlyReturnsCard } from "@/components/performance/monthly-returns-card";
import {
  EmptyState,
  ErrorCard,
  PerformanceSkeleton,
} from "@/components/performance/performance-primitives";
import { SummaryStrip } from "@/components/performance/summary-strip";
import {
  axisMonthLabel,
  CATEGORY_COLORS,
  type Category,
  fullMonthLabel,
  type MonthRow,
  type PerformanceData,
  type PerformanceMonth,
} from "@/components/performance/types";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { prefetchPortfolio, trpcQueryUtils } from "@/lib/route-prefetch";
import { isFxRateRequired, queryErrorMessage } from "@/lib/trpcErrors";

/** A month-end history only changes when a new close lands. */
const HISTORY_FRESH_MS = 30 * 60 * 1_000;
const DEFAULT_MONTHS: PerformanceWindow = 12;

export const Route = createFileRoute("/_app/performance")({
  loader: ({ preload }) =>
    prefetchPortfolio(preload, (input) => [
      trpcQueryUtils.performance.history.prefetch(
        { ...input, months: DEFAULT_MONTHS },
        { staleTime: HISTORY_FRESH_MS, gcTime: HISTORY_FRESH_MS },
      ),
      trpcQueryUtils.performance.benchmarks.prefetch(
        { ...input, months: DEFAULT_MONTHS },
        { staleTime: HISTORY_FRESH_MS, gcTime: HISTORY_FRESH_MS },
      ),
    ]),
  component: PerformancePage,
});

function PerformancePage() {
  const { i18n } = useLingui();
  const [months, setMonths] = useState<PerformanceWindow>(DEFAULT_MONTHS);
  const portfolioInput = usePortfolioQueryInput();
  const [afterMonth, setAfterMonth] = useState<string>();
  const [showEstimates, setShowEstimates] = useState(false);
  const changeStart = (month: string | undefined) => {
    setAfterMonth(month);
    setShowEstimates(false);
  };
  const input = {
    ...portfolioInput,
    months,
    ...(afterMonth ? { afterMonth } : {}),
  };

  const history = trpc.performance.history.useQuery(input, {
    staleTime: HISTORY_FRESH_MS,
    gcTime: HISTORY_FRESH_MS,
    // Keep only the month picker mounted when switching the opening close.
    placeholderData: (previous) =>
      previous?.summary.displayCurrency === input.displayCurrency &&
      previous.measurement.closingMonths.includes(afterMonth ?? "")
        ? previous
        : undefined,
  });

  // Its own request, so a slow or failed benchmark never holds the page.
  const benchmarks = trpc.performance.benchmarks.useQuery(input, {
    staleTime: HISTORY_FRESH_MS,
    gcTime: HISTORY_FRESH_MS,
  });

  const data = history.isPlaceholderData ? undefined : history.data;
  const estimates = !!data && hasPriceGaps(data.quotes);
  const comparison = benchmarks.isError ? undefined : benchmarks.data;
  const comparisonGaps = !!comparison && hasPriceGaps(comparison.quotes);
  // A refetch across midnight or a price refresh may change just one leg.
  const mismatch =
    !!data &&
    !!comparison &&
    (comparison.displayCurrency !== data.summary.displayCurrency ||
      comparison.baselineAsOf !== data.measurement.baselineAsOf ||
      comparison.asOf !== data.summary.asOf ||
      comparison.price.return !== data.summary.cumulativeReturn);
  const guarded = !benchmarks.isError && (estimates || comparisonGaps);
  const compare = !mismatch && (!guarded || showEstimates);
  const otherGaps =
    comparisonGaps &&
    data &&
    (["missing", "manual", "carried"] as const).some((key) =>
      comparison.quotes[key].some(
        (ticker) => !data.quotes[key].includes(ticker),
      ),
    );

  const closes = useMemo<(PerformanceData["opening"] | PerformanceMonth)[]>(
    () =>
      data?.opening.openPositions
        ? [data.opening, ...data.months]
        : (data?.months ?? []),
    [data?.months, data?.opening],
  );
  const chartRows = useMemo<MonthRow[]>(
    () =>
      closes.map((month) => {
        const movement = "netFlow" in month ? month : undefined;
        return {
          opening: !movement,
          key: month.key,
          label: axisMonthLabel(month.key, i18n.locale),
          fullLabel: fullMonthLabel(month.key, i18n.locale),
          marketValue: Number(month.marketValue),
          investedCost: Number(month.investedCost),
          netFlow: Number(movement?.netFlow ?? 0),
          cumulativeNetFlow: Number(movement?.cumulativeNetFlow ?? 0),
          unrealizedPnl: Number(month.unrealizedPnl),
          result: movement?.result == null ? null : Number(movement.result),
          monthlyReturn:
            movement?.monthlyReturn == null
              ? null
              : Number(movement.monthlyReturn),
          cumulativeReturn:
            movement?.cumulativeReturn == null
              ? null
              : Number(movement.cumulativeReturn),
          drawdown:
            movement?.drawdown == null ? null : Number(movement.drawdown),
          ...Object.fromEntries(
            month.byAssetClass.map((entry) => [
              entry.assetClass,
              Number(entry.marketValue),
            ]),
          ),
        };
      }),
    [closes, i18n.locale],
  );
  const rows = useMemo(
    () => (chartRows[0]?.opening ? chartRows.slice(1) : chartRows),
    [chartRows],
  );

  /** Categories ordered by their largest value, so stacking stays stable. */
  const categories = useMemo<Category[]>(() => {
    const peaks = new Map<AssetClass, number>();

    for (const month of closes) {
      for (const entry of month.byAssetClass) {
        const value = Number(entry.marketValue);

        peaks.set(
          entry.assetClass,
          Math.max(peaks.get(entry.assetClass) ?? 0, value),
        );
      }
    }

    return [...peaks.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([assetClass], index) => ({
        assetClass,
        color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
      }));
  }, [closes]);

  const empty =
    !!data &&
    data.byAsset.length === 0 &&
    Number(data.summary.currentValue) === 0;
  const missingManualRate =
    !!history.error &&
    isFxRateRequired(history.error) &&
    portfolioInput.fxSource === "manual" &&
    !portfolioInput.manualRate;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            <Trans id="performance.title">Performance</Trans>
          </h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            <Trans id="performance.subtitle">
              Month-end history of what the portfolio was worth, how much of it
              is result, and where that result comes from.
            </Trans>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={String(months)}
            onValueChange={(value) => {
              if (!value) return;
              setMonths(Number(value) as PerformanceWindow);
              changeStart(undefined);
            }}
            aria-label={i18n._(
              t({ id: "performance.window", message: "History window" }),
            )}
          >
            {PERFORMANCE_WINDOWS.map((option) => (
              <ToggleGroupItem
                key={option}
                value={String(option)}
                className="px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                aria-label={i18n._(
                  t({
                    id: "performance.windowMonths",
                    message: plural(
                      { count: option },
                      { one: "Last # month", other: "Last # months" },
                    ),
                  }),
                )}
              >
                <Trans id="performance.windowShort">{option}M</Trans>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void history.refetch();
              void benchmarks.refetch();
            }}
            disabled={history.isFetching || benchmarks.isFetching}
          >
            <RefreshCw
              className={`size-4 ${history.isFetching ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <Trans id="performance.refresh">Refresh</Trans>
          </Button>
        </div>
      </header>

      {history.data && !empty && !history.error ? (
        <MeasurementPeriod
          data={history.data}
          afterMonth={afterMonth}
          onChange={changeStart}
          pending={history.isPlaceholderData}
        />
      ) : null}

      {history.isPending || history.isPlaceholderData ? (
        <PerformanceSkeleton />
      ) : null}

      {missingManualRate ? (
        <ErrorCard>
          <Trans id="performance.manualRateMissing">
            Set a manual USD/BRL rate in the settings to consolidate this
            history.
          </Trans>
        </ErrorCard>
      ) : null}

      {history.error && !missingManualRate ? (
        <ErrorCard>
          {history.error.message === "INVALID_OPENING_MONTH" ? (
            <Trans id="performance.startUnavailable">
              This closing month is no longer available.
            </Trans>
          ) : (
            queryErrorMessage(history.error)
          )}
          {afterMonth && (
            <Button
              type="button"
              variant="outline"
              className="ms-2 text-foreground"
              size="sm"
              onClick={() => changeStart(undefined)}
            >
              <Trans id="performance.reset">Use full window</Trans>
            </Button>
          )}
        </ErrorCard>
      ) : null}

      {data && empty ? <EmptyState /> : null}

      {data && !empty && !history.error ? (
        <div className="space-y-5">
          <HistoryCoverage quotes={data.quotes} />
          <SummaryStrip
            summary={data.summary}
            estimated={estimates}
            flatFx={data.fx.source === "manual" && !!data.fx.usdBrlRate}
          />

          {mismatch ? (
            <p role="status" className="rounded-lg border p-3 text-sm">
              <Trans id="performance.mismatch">
                The comparison and the history use different dates or prices.
                Refresh both before comparing.
              </Trans>
            </p>
          ) : (
            guarded && (
              <div className="space-y-2">
                {otherGaps && <HistoryCoverage quotes={comparison.quotes} />}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-expanded={showEstimates}
                  className="h-auto min-h-9 max-w-full whitespace-normal py-1.5"
                  onClick={() => setShowEstimates(!showEstimates)}
                >
                  {showEstimates ? (
                    <Trans id="performance.hideEstimated">
                      Hide estimated comparison
                    </Trans>
                  ) : (
                    <Trans id="performance.showEstimated">
                      Compare with estimated prices
                    </Trans>
                  )}
                </Button>
              </div>
            )
          )}

          {compare && (
            <BenchmarkCard
              data={comparison}
              estimated={guarded}
              failed={benchmarks.isError}
              retrying={benchmarks.isFetching}
              onRetry={() => void benchmarks.refetch()}
            />
          )}

          <EvolutionCard
            rows={chartRows}
            currency={data.summary.displayCurrency}
            comparison={compare ? comparison : undefined}
          />

          <MonthlyReturnsCard
            rows={rows}
            years={data.years}
            summary={data.summary}
          />

          <CategoriesCard
            rows={chartRows}
            breakdown={data.byAssetClass}
            summary={data.summary}
            categories={categories}
          />

          <ContributorsCard
            assets={data.byAsset}
            currency={data.summary.displayCurrency}
          />
        </div>
      ) : null}
    </div>
  );
}
