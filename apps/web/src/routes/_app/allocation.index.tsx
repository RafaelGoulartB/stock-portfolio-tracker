import { msg, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type {
  AllocationMarkColor,
  AllocationRow,
  NextResult,
} from "@portifolio-tracker/shared";
import {
  CASH_TICKER,
  nonNegativeDecimal,
  positiveDecimal,
  unpricedHolding,
  weightRatio,
} from "@portifolio-tracker/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Calculator, RefreshCw, TriangleAlert } from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AddAssetDialog,
  type AddAssetValues,
} from "@/components/allocation/add-asset-dialog";
import { AllocationDeepFinderButton } from "@/components/allocation/allocation-deep-finder";
import {
  type AllocationFilterState,
  readStoredFilters,
  storeFilters,
} from "@/components/allocation/allocation-filters";
import {
  ALLOCATION_COLUMNS,
  type AllocationColumn,
  type AllocationSort,
  AllocationTable,
  compareRows,
  defaultSortDirection,
  summarizeVisibleRows,
} from "@/components/allocation/allocation-table";
import {
  AllocationToolbar,
  COLUMN_PRESETS,
  DEFAULT_QUARTER_COUNT,
  QUARTER_COUNTS,
} from "@/components/allocation/allocation-toolbar";
import { SizeCheckButton } from "@/components/allocation/size-check";
import {
  TargetsEditorButton,
  TargetsNotice,
} from "@/components/allocation/targets-editor";
import { PageContent } from "@/components/page-content";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAllocationListInput } from "@/lib/allocation-query";
import { isInPlan, matchesStatus } from "@/lib/allocation-status-filter";
import { trpc } from "@/lib/api";
import {
  CATEGORY_ALL,
  CATEGORY_NONE,
  matchesCategory,
} from "@/lib/category-filter";
import { useFxQuote } from "@/lib/fx";
import { parseMoneyInput, parsePercentInput } from "@/lib/numeric-input";
import {
  currentQuarter,
  type Quarter,
  quarterWindow,
  shiftQuarter,
  toQuarter,
} from "@/lib/quarters";
import { prefetchPortfolio, trpcQueryUtils } from "@/lib/route-prefetch";
import { useSettings } from "@/lib/settings";
import { isFxRateRequired, queryErrorMessage } from "@/lib/trpcErrors";
import { useRefreshQuotes } from "@/lib/use-refresh-quotes";
import { useReviewMutations } from "@/lib/use-review-mutations";

export const Route = createFileRoute("/_app/allocation/")({
  loader: ({ preload }) =>
    prefetchPortfolio(preload, (input) => [
      trpcQueryUtils.allocation.list.prefetch(input),
      trpcQueryUtils.categories.list.prefetch(),
    ]),
  component: AllocationPage,
});

const FREE_ORDER_KEY = "portfolio.allocation.freeOrder";
const QUARTER_COUNT_KEY = "portfolio.allocation.quarters";
const COLUMN_STORAGE_KEY = "portfolio.allocation.columns.v3";
/** Choices saved while the table still had a score column. */
const SCORE_COLUMN_STORAGE_KEY = "portfolio.allocation.columns.v2";

function initialColumns(): Set<AllocationColumn> {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(COLUMN_STORAGE_KEY) ??
        localStorage
          .getItem(SCORE_COLUMN_STORAGE_KEY)
          ?.replace('"score"', '"fill"') ??
        "null",
    );
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((value): value is AllocationColumn =>
        ALLOCATION_COLUMNS.includes(value as AllocationColumn),
      );
      if (valid.includes("ticker")) return new Set(valid);
    }
  } catch {
    // Storage is only a convenience; the standard preset remains available.
  }
  return new Set(COLUMN_PRESETS.standard);
}

function storedNumber(key: string, allowed: readonly number[]): number | null {
  try {
    const value = Number(localStorage.getItem(key));

    return allowed.includes(value) ? value : null;
  } catch {
    return null;
  }
}

function storeValue(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is a convenience; the choice still applies to this session.
  }
}

/**
 * Where the quarter grid ends by default: the newest quarter that already
 * has a review, which is how far the research has advanced. With nothing
 * reviewed yet it falls back to the last completed quarter, because the
 * current one has no earnings to grade. A watch-next flag on that newest
 * review pulls the following quarter into view so the empty cell is visible.
 */
function defaultQuarterEnd(rows: readonly AllocationRow[]): Quarter {
  const periods = rows.flatMap((row) =>
    row.reviews.map((review) => review.period),
  );
  const newest = periods.sort().at(-1);
  const current = currentQuarter();
  const fallback = shiftQuarter(current, -1);

  if (!newest) {
    return fallback;
  }

  const reviewed = toQuarter(newest);
  const end = reviewed.key > current.key ? fallback : reviewed;
  const watchExtends = rows.some((row) =>
    row.reviews.some((review) => review.period === end.key && review.watchNext),
  );

  return watchExtends ? shiftQuarter(end, 1) : end;
}

function AllocationPage() {
  const { i18n } = useLingui();
  const utils = trpc.useUtils();
  const { displayCurrency, quoteSource } = useSettings();
  const fx = useFxQuote();

  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<AllocationSort>({
    id: "fill",
    direction: "asc",
  });
  const [freeOrder, setFreeOrder] = useState(() => {
    try {
      return localStorage.getItem(FREE_ORDER_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [quarterCount, setQuarterCount] = useState(
    () =>
      storedNumber(QUARTER_COUNT_KEY, QUARTER_COUNTS) ?? DEFAULT_QUARTER_COUNT,
  );
  const [quarterEndKey, setQuarterEndKey] = useState<string | null>(null);
  const [visibleColumns, setVisibleColumns] =
    useState<Set<AllocationColumn>>(initialColumns);
  const [filters, setFilters] = useState<AllocationFilterState>(() =>
    readStoredFilters(),
  );

  const allocationListInput = useAllocationListInput();

  const allocation = trpc.allocation.list.useQuery(allocationListInput);
  const categories = trpc.categories.list.useQuery();
  const shouldLoadNextResults =
    visibleColumns.has("nextResult") || sort.id === "nextResult";
  const nextResultsQuery = trpc.allocation.nextResults.useQuery(undefined, {
    enabled: shouldLoadNextResults,
    staleTime: 30 * 60 * 1_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const nextResults = useMemo(
    () =>
      new Map<string, NextResult>(
        (nextResultsQuery.data?.results ?? []).map((result) => [
          result.ticker.toUpperCase(),
          result,
        ]),
      ),
    [nextResultsQuery.data?.results],
  );

  const { isRefreshingQuotes, refreshQuotes } =
    useRefreshQuotes(allocationListInput);
  /** Latest in-flight mark write per ticker — older failures must not rollback. */
  const markWriteGeneration = useRef(new Map<string, number>());

  const waitingForRate =
    !!allocation.error && isFxRateRequired(allocation.error) && fx.isPending;
  const fxFailed =
    !!allocation.error &&
    isFxRateRequired(allocation.error) &&
    fx.fxSource !== "manual" &&
    !!fx.error;

  async function refresh() {
    await Promise.all([
      utils.allocation.list.invalidate(),
      utils.allocation.history.invalidate(),
    ]);
  }

  async function refreshPortfolioValuations() {
    await Promise.all([
      refresh(),
      utils.positions.list.invalidate(),
      utils.positions.daily.invalidate(),
      utils.positions.finder.invalidate(),
      utils.positions.finderWindows.invalidate(),
      utils.performance.invalidate(),
      utils.risk.invalidate(),
      utils.goals.overview.invalidate(),
    ]);
  }

  function reportError(error: unknown) {
    toast.error(queryErrorMessage(error));
  }

  function updateColumns(next: Set<AllocationColumn>) {
    setVisibleColumns(next);
    try {
      localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      // The preference still applies for the current session.
    }
  }

  function updateFilters(next: AllocationFilterState) {
    setFilters(next);
    storeFilters(next);
  }

  const upsertAsset = trpc.allocation.upsertAsset.useMutation({
    onSuccess: async (_result, input) => {
      // Categories also lists watched tickers, so a new row belongs there
      // even without a category.
      await Promise.all([refresh(), utils.categories.list.invalidate()]);
      if (input.assetClass !== undefined) {
        await utils.allocation.nextResults.invalidate();
      }
      if (input.categoryId !== undefined) {
        await Promise.all([
          utils.positions.daily.invalidate(),
          utils.risk.invalidate(),
        ]);
      }
    },
    onError: reportError,
  });
  const setMarkColor = trpc.allocation.upsertAsset.useMutation({
    onMutate: async ({ ticker, markColor }) => {
      if (markColor === undefined) {
        return undefined;
      }

      const generation = (markWriteGeneration.current.get(ticker) ?? 0) + 1;
      markWriteGeneration.current.set(ticker, generation);

      await utils.allocation.list.cancel(allocationListInput);
      const previous = utils.allocation.list.getData(allocationListInput);

      utils.allocation.list.setData(allocationListInput, (current) => {
        if (!current) {
          return current;
        }

        return {
          ...current,
          rows: current.rows.map((row) =>
            row.ticker === ticker ? { ...row, markColor, tracked: true } : row,
          ),
        };
      });

      return { previous, ticker, generation };
    },
    onError: (error, _input, context) => {
      if (
        context &&
        markWriteGeneration.current.get(context.ticker) ===
          context.generation &&
        context.previous
      ) {
        utils.allocation.list.setData(allocationListInput, context.previous);
      }

      reportError(error);
    },
  });
  const removeAsset = trpc.allocation.removeAsset.useMutation({
    onSuccess: async (result) => {
      toast.success(
        i18n._(
          msg({
            id: "allocation.removed",
            message: "Asset removed from the table",
          }),
        ),
      );
      await Promise.all([
        refresh(),
        utils.allocation.nextResults.invalidate(),
        utils.categories.list.invalidate(),
      ]);

      return result;
    },
    onError: reportError,
  });
  const reorder = trpc.allocation.reorder.useMutation({
    onSuccess: refresh,
    onError: reportError,
  });
  const { upsertReview, removeReview } =
    useReviewMutations(allocationListInput);
  const setManualValue = trpc.allocation.setManualValue.useMutation({
    onSuccess: refreshPortfolioValuations,
    onError: reportError,
  });
  const setCashBalance = trpc.allocation.setCashBalance.useMutation({
    onSuccess: refreshPortfolioValuations,
    onError: reportError,
  });

  const saving =
    upsertAsset.isPending ||
    removeAsset.isPending ||
    reorder.isPending ||
    upsertReview.isPending ||
    removeReview.isPending ||
    setManualValue.isPending ||
    setCashBalance.isPending;

  const allRows = allocation.data?.rows ?? [];
  const categoryOptions = categories.data?.categories ?? [];
  const categoryByTicker = useMemo(() => {
    const map = new Map<string, string | null>();

    for (const asset of categories.data?.assets ?? []) {
      map.set(asset.ticker, asset.categoryId);
    }

    return map;
  }, [categories.data?.assets]);

  // Drop a stale pick if the category was deleted elsewhere. Memoized so the
  // fallback object stays stable for the row filter below.
  const activeFilters = useMemo<AllocationFilterState>(
    () =>
      filters.category === CATEGORY_ALL ||
      filters.category === CATEGORY_NONE ||
      categoryOptions.some((category) => category.id === filters.category)
        ? filters
        : { ...filters, category: CATEGORY_ALL },
    [filters, categoryOptions],
  );
  const statusCounts = useMemo(() => {
    const planned = allRows.filter(isInPlan).length;

    return {
      any: allRows.length,
      invested: planned,
      radar: allRows.length - planned,
    };
  }, [allRows]);

  const rows = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase(i18n.locale);
    const filtered = allRows.filter((row) => {
      if (
        needle &&
        !row.ticker.toLocaleLowerCase(i18n.locale).includes(needle)
      ) {
        return false;
      }

      const categoryId = categoryByTicker.get(row.ticker) ?? null;

      return (
        matchesCategory(activeFilters.category, categoryId) &&
        matchesStatus(activeFilters, row)
      );
    });

    // Free order keeps the stored rank the API already sorted by.
    return freeOrder
      ? filtered
      : filtered.sort((a, b) => compareRows(a, b, sort, nextResults));
  }, [
    allRows,
    search,
    activeFilters,
    categoryByTicker,
    sort,
    nextResults,
    freeOrder,
    i18n.locale,
  ]);

  // Stable across unrelated renders (typing in the search box, sorting) so the
  // memoized quarter cells are not invalidated by a brand-new quarter object.
  const quarterEnd = useMemo(
    () =>
      quarterEndKey ? toQuarter(quarterEndKey) : defaultQuarterEnd(allRows),
    [quarterEndKey, allRows],
  );
  const quarters = useMemo(
    () => quarterWindow(quarterEnd, quarterCount),
    [quarterEnd, quarterCount],
  );
  const visibleSummary = allocation.data
    ? summarizeVisibleRows(rows, allocation.data.summary.displayCurrency)
    : undefined;

  /** Percent cell edits: an empty value clears the field. */
  function editPercent(ticker: string, text: string) {
    if (text.trim().length === 0) {
      upsertAsset.mutate({ ticker, targetWeight: null });

      return;
    }

    const parsed = parsePercentInput(text);

    if (parsed === null || !weightRatio.safeParse(parsed).success) {
      toast.error(
        i18n._(
          msg({
            id: "allocation.invalidPercent",
            message: "Enter a percentage, e.g. 1,5 or -20",
          }),
        ),
      );

      return;
    }

    upsertAsset.mutate({ ticker, targetWeight: parsed });
  }

  /** Market value of an unquoted position. Empty clears the stored override. */
  function editValue(ticker: string, text: string) {
    if (ticker === CASH_TICKER) {
      const parsed =
        text.trim().length === 0 ? "0" : parseMoneyInput(text, displayCurrency);

      if (parsed === null || !nonNegativeDecimal.safeParse(parsed).success) {
        toast.error(
          i18n._(
            msg({
              id: "allocation.invalidCashValue",
              message: "Enter a cash value of zero or more.",
            }),
          ),
        );
        return;
      }

      setCashBalance.mutate({
        marketValue: parsed,
        displayCurrency,
        usdBrlRate: fx.effectiveRate,
      });
      return;
    }

    if (text.trim().length === 0) {
      setManualValue.mutate({
        ticker,
        marketValue: null,
        displayCurrency,
        usdBrlRate: fx.effectiveRate,
      });

      return;
    }

    const parsed = parseMoneyInput(text, displayCurrency);

    if (parsed === null || !positiveDecimal.safeParse(parsed).success) {
      toast.error(
        i18n._(
          msg({
            id: "allocation.invalidValue",
            message: "Enter a market value, e.g. 50000",
          }),
        ),
      );

      return;
    }

    setManualValue.mutate({
      ticker,
      marketValue: parsed,
      displayCurrency,
      usdBrlRate: fx.effectiveRate,
    });
  }

  async function addAsset(values: AddAssetValues) {
    await upsertAsset.mutateAsync(values);
    toast.success(
      i18n._(
        t({
          id: "allocation.added",
          message: `${values.ticker} is now on the table`,
        }),
      ),
    );
  }

  const unpriced =
    allocation.data?.rows.filter(unpricedHolding).map((row) => row.ticker) ??
    [];

  return (
    <PageContent width="wide" className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            <Trans id="allocation.title">Allocation</Trans>
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            <Trans id="allocation.subtitleV4">
              What you own against what you planned to own. Edit any cell in the
              table; the emptiest targets come first.
            </Trans>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshQuotes()}
            disabled={allocation.isFetching || isRefreshingQuotes}
          >
            <RefreshCw
              className={`size-4 ${allocation.isFetching || isRefreshingQuotes ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <Trans id="quotes.refresh">Refresh quotes</Trans>
          </Button>
          <Button asChild size="sm">
            <Link to="/contribute">
              <Calculator aria-hidden="true" />
              <Trans id="allocation.contribute">Plan contribution</Trans>
            </Link>
          </Button>
          <TargetsEditorButton data={allocation.data} onSaved={refresh} />
          {allocation.data ? <SizeCheckButton data={allocation.data} /> : null}
          <AllocationDeepFinderButton
            rows={allocation.data?.rows ?? []}
            categories={categoryOptions}
            categoryByTicker={categoryByTicker}
            displayCurrency={
              allocation.data?.summary.displayCurrency ?? displayCurrency
            }
            usdBrlRate={fx.effectiveRate}
            quoteSource={quoteSource}
            manualPrices={allocationListInput.manualPrices}
            disabled={!allocation.data || categories.isPending}
            onSetMarkColor={(ticker, markColor) =>
              setMarkColor.mutate({ ticker, markColor })
            }
          />
          <AddAssetDialog
            categories={categoryOptions}
            onSubmit={addAsset}
            saving={upsertAsset.isPending}
          />
        </div>
      </header>

      <AllocationToolbar
        search={search}
        onSearchChange={setSearch}
        filters={activeFilters}
        onFiltersChange={updateFilters}
        statusCounts={statusCounts}
        categories={categoryOptions}
        quarterStart={quarters[0] ?? quarterEnd}
        quarterEnd={quarterEnd}
        quarterCount={quarterCount}
        onQuarterEndChange={(quarter) => setQuarterEndKey(quarter.key)}
        onQuarterEndReset={() => setQuarterEndKey(null)}
        onQuarterCountChange={(count) => {
          setQuarterCount(count);
          storeValue(QUARTER_COUNT_KEY, String(count));
        }}
        visibleColumns={visibleColumns}
        onColumnsChange={updateColumns}
        freeOrder={freeOrder}
        onFreeOrderChange={(checked) => {
          setFreeOrder(checked);
          storeValue(FREE_ORDER_KEY, String(checked));
        }}
      />

      {unpriced.length ? (
        <p
          className="flex items-start gap-2 rounded-xl border bg-card px-4 py-3 text-sm"
          role="status"
        >
          <TriangleAlert
            className="mt-0.5 size-4 shrink-0 text-caution"
            aria-hidden="true"
          />
          <span>
            <Trans id="allocation.partialWeights">
              Partial value. Refresh quotes or enter a value for{" "}
              {unpriced.join(", ")} to see weights and compare them with your
              targets.
            </Trans>
          </span>
        </p>
      ) : null}
      {allocation.data ? <TargetsNotice data={allocation.data} /> : null}

      {allocation.data ? (
        <MarketSignalsNotice
          available={allocation.data.marketSignals.available}
          unavailable={allocation.data.marketSignals.unavailable}
        />
      ) : null}

      {allocation.isPending || waitingForRate ? <TableSkeleton /> : null}
      {fxFailed ? (
        <ErrorCard>
          <Trans id="positions.fxFailed">
            Could not fetch the exchange rate. Try another source or enter it
            manually.
          </Trans>
        </ErrorCard>
      ) : null}
      {allocation.error && !waitingForRate && !fxFailed ? (
        <ErrorCard>{queryErrorMessage(allocation.error)}</ErrorCard>
      ) : null}

      {allocation.data ? (
        <AllocationTable
          rows={rows}
          quarters={quarters}
          summary={visibleSummary}
          visibleColumns={visibleColumns}
          sort={sort}
          onSort={(id: AllocationColumn) =>
            setSort((current) =>
              current.id === id
                ? {
                    id,
                    direction: current.direction === "asc" ? "desc" : "asc",
                  }
                : { id, direction: defaultSortDirection(id) },
            )
          }
          freeOrder={freeOrder}
          onReorder={(tickers) => reorder.mutate({ tickers })}
          onEditTarget={(ticker, text) => editPercent(ticker, text)}
          onEditValue={(ticker, text) => editValue(ticker, text)}
          onClearAnalysis={(ticker) =>
            upsertAsset.mutate({
              ticker,
              targetWeight: null,
              valuationRef: null,
            })
          }
          onRemoveAsset={(row) => removeAsset.mutate({ ticker: row.ticker })}
          onSetMarkColor={(
            ticker: string,
            markColor: AllocationMarkColor | null,
          ) => setMarkColor.mutate({ ticker, markColor })}
          onSaveReview={upsertReview.mutate}
          onRemoveReview={removeReview.mutate}
          missing={allocation.data.quotes.missing}
          nextResults={nextResults}
          nextResultsLoading={
            shouldLoadNextResults && nextResultsQuery.isPending
          }
          saving={saving}
        />
      ) : null}

      {visibleSummary && !unpriced.length ? (
        <p className="text-xs text-muted-foreground">
          <Trans id="allocation.footnoteV4">
            {visibleSummary.investedAssets} invested ·{" "}
            {visibleSummary.watchOnlyAssets} watch-only ·{" "}
            {visibleSummary.belowPlan} below target · {visibleSummary.paused} on
            hold
          </Trans>
        </p>
      ) : null}
    </PageContent>
  );
}

/**
 * Says when price history is missing, because the checks that depend on it
 * then go quiet without anything else on screen.
 */
function MarketSignalsNotice({
  available,
  unavailable,
}: {
  available: boolean;
  unavailable: readonly string[];
}) {
  if (available && unavailable.length === 0) return null;

  const shown = unavailable.slice(0, 5).join(", ");
  const count = unavailable.length;

  return (
    <p className="flex items-start gap-2 text-xs text-amber-600 dark:text-amber-400">
      <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      {!available ? (
        <Trans id="allocation.signalsManualV4">
          Manual quotes carry no price history, so nothing here can tell when a
          price halved in a year or moved away from your fair value.
        </Trans>
      ) : (
        <Trans id="allocation.signalsUnavailableV4">
          No price history for {shown}
          {count > 5 ? "…" : ""}. The app cannot tell when that price halved in
          a year or moved away from your fair value.
        </Trans>
      )}
    </p>
  );
}

function ErrorCard({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardContent className="py-6 text-sm text-destructive">
        {children}
      </CardContent>
    </Card>
  );
}

function TableSkeleton() {
  const rows = ["one", "two", "three", "four", "five", "six", "seven"];

  return (
    <Card className="gap-3 p-5">
      <Skeleton className="h-8 w-full" />
      {rows.map((row) => (
        <Skeleton key={row} className="h-9 w-full" />
      ))}
    </Card>
  );
}
