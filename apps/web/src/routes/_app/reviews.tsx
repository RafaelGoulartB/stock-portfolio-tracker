import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, CircleCheck } from "lucide-react";
import { useMemo } from "react";
import {
  ErrorCard,
  PerformanceSkeleton,
} from "@/components/performance/performance-primitives";
import {
  buildReviewQueue,
  matchesScope,
  type ReviewScope,
  type ReviewSort,
} from "@/components/reviews/queue";
import { ReviewControls } from "@/components/reviews/review-controls";
import { ReviewDesk } from "@/components/reviews/review-desk";
import { ReviewQueue } from "@/components/reviews/review-queue";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatWeight } from "@/lib/format";
import { ledgerToday } from "@/lib/ledger-day";
import { prefetchPortfolio, trpcQueryUtils } from "@/lib/route-prefetch";
import { queryErrorMessage } from "@/lib/trpcErrors";
import { useReviewMutations } from "@/lib/use-review-mutations";

/** The results calendar moves in days, not minutes. */
const RESULTS_FRESH_MS = 30 * 60 * 1_000;

type ReviewSearch = {
  ticker?: string;
  scope?: ReviewScope;
  sort?: ReviewSort;
};

export const Route = createFileRoute("/_app/reviews")({
  validateSearch: (search: Record<string, unknown>): ReviewSearch => ({
    ticker:
      typeof search.ticker === "string"
        ? search.ticker.toUpperCase()
        : undefined,
    scope:
      search.scope === "all" || search.scope === "watch"
        ? search.scope
        : undefined,
    sort:
      search.sort === "weight" || search.sort === "ticker"
        ? search.sort
        : undefined,
  }),
  loader: ({ preload }) =>
    prefetchPortfolio(preload, (input) => [
      trpcQueryUtils.allocation.list.prefetch(input),
      trpcQueryUtils.allocation.nextResults.prefetch(undefined, {
        staleTime: RESULTS_FRESH_MS,
      }),
    ]),
  component: ReviewsPage,
});

function ReviewsPage() {
  const { i18n } = useLingui();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const input = usePortfolioQueryInput();
  const allocation = trpc.allocation.list.useQuery(input);
  const results = trpc.allocation.nextResults.useQuery(undefined, {
    staleTime: RESULTS_FRESH_MS,
  });
  const { upsertReview, removeReview } = useReviewMutations(input);
  const saving = upsertReview.isPending || removeReview.isPending;
  const today = ledgerToday();
  const scope = search.scope ?? "held";
  const sort =
    scope === "watch" && search.sort === "weight"
      ? "date"
      : (search.sort ?? "date");

  const { scheduled, due, unscheduled } = useMemo(
    () =>
      buildReviewQueue(
        allocation.data?.rows ?? [],
        results.data?.results ?? [],
        today,
        scope,
        sort,
      ),
    [allocation.data, results.data, today, scope, sort],
  );
  const selected =
    scheduled.find((item) => item.row.ticker === search.ticker) ??
    due[0] ??
    null;
  const total = scheduled.length;
  const graded = total - due.length;
  const dueWeight = due.reduce(
    (sum, item) => sum + Number(item.row.currentWeight),
    0,
  );
  const loading = allocation.isPending || results.isPending;

  function select(
    ticker: string | undefined,
    nextScope = scope,
    nextSort = sort,
  ) {
    void navigate({
      search: {
        ticker,
        scope: nextScope === "held" ? undefined : nextScope,
        sort: nextSort === "date" ? undefined : nextSort,
      },
      replace: true,
      resetScroll: false,
    });
  }

  /** The next one still due, wrapping so a skipped company comes back. */
  function advance(from: string) {
    const index = due.findIndex((item) => item.row.ticker === from);
    const rest = [...due.slice(index + 1), ...due.slice(0, Math.max(index, 0))];
    select(rest[0]?.row.ticker);
  }

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          <Trans id="reviews.title">Reviews</Trans>
        </h1>
        <p className="text-sm text-muted-foreground">
          <Trans id="reviews.subtitle">
            Check upcoming earnings dates and grade each company's latest
            published results.
          </Trans>
        </p>
      </header>

      <ReviewControls
        disabled={saving}
        scope={scope}
        sort={sort}
        onChange={(nextScope, nextSort) => {
          // Keep the open editor and its draft if the company is still visible.
          const ticker =
            selected && matchesScope(selected.row, nextScope)
              ? selected.row.ticker
              : undefined;
          select(ticker, nextScope, nextSort);
        }}
      />

      {loading ? <PerformanceSkeleton /> : null}
      {allocation.error ? (
        <ErrorCard>{queryErrorMessage(allocation.error)}</ErrorCard>
      ) : results.error ? (
        <ErrorCard>{queryErrorMessage(results.error)}</ErrorCard>
      ) : null}

      {!loading && allocation.data && results.data ? (
        total === 0 && unscheduled.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              <Trans id="reviews.empty">No assets match this filter.</Trans>
            </CardContent>
          </Card>
        ) : (
          <>
            {total > 0 ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <p className="font-medium">
                    <Trans id="reviews.progress">
                      {graded} of {total} graded
                    </Trans>
                    {unscheduled.length > 0 ? (
                      <span className="ml-2 font-normal text-muted-foreground">
                        ·{" "}
                        <Trans id="reviews.undatedCount">
                          {unscheduled.length} without a date
                        </Trans>
                      </span>
                    ) : null}
                  </p>
                  {dueWeight > 0 ? (
                    <p className="text-muted-foreground tabular-nums">
                      <Trans id="reviews.progressLeft">
                        {formatWeight(String(dueWeight))} of the portfolio still
                        without a current grade
                      </Trans>
                    </p>
                  ) : null}
                </div>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={total}
                  aria-valuenow={graded}
                  aria-label={i18n._(
                    t({
                      id: "reviews.progressLabel",
                      message: "Companies graded",
                    }),
                  )}
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
                    style={{ width: `${(graded / total) * 100}%` }}
                  />
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
              <ReviewQueue
                key={`${scope}-${sort}`}
                scheduled={scheduled}
                unscheduled={unscheduled}
                selected={selected?.row.ticker ?? null}
                disabled={saving}
                onSelect={select}
              />
              {selected ? (
                <ReviewDesk
                  key={`${selected.row.ticker}-${selected.cycle.period}`}
                  item={selected}
                  saving={saving}
                  onSave={(review) => {
                    upsertReview.mutate(review, {
                      onSuccess: () => {
                        // Notes without a grade stay in the queue.
                        if (
                          review.grade !== null &&
                          selected.cycle.status === "due"
                        )
                          advance(review.ticker);
                      },
                    });
                  }}
                  onRemove={removeReview.mutate}
                  onSkip={
                    due.length > 1 && selected.cycle.status === "due"
                      ? () => advance(selected.row.ticker)
                      : undefined
                  }
                />
              ) : total === 0 ? (
                <Card>
                  <CardContent className="py-12 text-center text-sm text-muted-foreground">
                    <Trans id="reviews.noCalendar">
                      No upcoming dates are available. Open an asset to review a
                      quarter manually.
                    </Trans>
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
                    <CircleCheck
                      className="size-6 text-gain"
                      aria-hidden="true"
                    />
                    <div className="max-w-md space-y-1">
                      <h2 className="font-medium">
                        <Trans id="reviews.allDoneTitle">
                          Every company is graded
                        </Trans>
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        <Trans id="reviews.allDoneBody">
                          Come back when the next results are out.
                        </Trans>
                      </p>
                    </div>
                    <Button asChild size="sm">
                      <Link to="/allocation">
                        <Trans id="reviews.allDoneAction">
                          See the allocation
                        </Trans>
                        <ChevronRight aria-hidden="true" />
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              )}
            </div>
          </>
        )
      ) : null}
    </div>
  );
}
