import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { unpricedHolding } from "@portifolio-tracker/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, CircleCheck } from "lucide-react";
import { useMemo, useState } from "react";
import {
  ErrorCard,
  PerformanceSkeleton,
} from "@/components/performance/performance-primitives";
import {
  buildReviewQueue,
  matchesScope,
  type ReviewScope,
  type ReviewSort,
  selectReview,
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
  period?: string;
  scope?: ReviewScope;
  sort?: ReviewSort;
};

export const Route = createFileRoute("/_app/reviews")({
  validateSearch: (search: Record<string, unknown>): ReviewSearch => ({
    ticker:
      typeof search.ticker === "string"
        ? search.ticker.toUpperCase()
        : undefined,
    period:
      typeof search.period === "string" && /^\d{4}Q[1-4]$/.test(search.period)
        ? search.period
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
  const partial = allocation.data?.rows.some(unpricedHolding) ?? false;
  const sort =
    (scope === "watch" || partial) && search.sort === "weight"
      ? "date"
      : (search.sort ?? "date");

  const [revision, setRevision] = useState(0);
  const queue = useMemo(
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
  const { scheduled, due, unscheduled } = queue;
  const selected = selectReview(queue, today, search.ticker, search.period);
  const total = scheduled.length;
  const graded = total - due.length;
  const dueWeight = partial
    ? null
    : due.reduce((sum, item) => sum + Number(item.row.plan.weight), 0);
  const loading = allocation.isPending || results.isPending;

  function select(
    ticker: string | undefined,
    nextScope = scope,
    nextSort = sort,
    period?: string,
    afterSave = false,
  ) {
    void navigate({
      search: {
        ticker,
        period,
        scope: nextScope === "held" ? undefined : nextScope,
        sort: nextSort === "date" ? undefined : nextSort,
      },
      replace: true,
      ignoreBlocker: afterSave,
      resetScroll: false,
    });
  }

  /** The next one still due, wrapping so a skipped company comes back. */
  function advance(from: string, afterSave = false) {
    const index = due.findIndex((item) => item.row.ticker === from);
    const rest = [...due.slice(index + 1), ...due.slice(0, Math.max(index, 0))];
    select(rest[0]?.row.ticker, scope, sort, undefined, afterSave);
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
        partial={partial}
        disabled={saving}
        scope={scope}
        sort={sort}
        onChange={(nextScope, nextSort) => {
          // Keep the open editor and its draft if the company is still visible.
          const ticker =
            selected && matchesScope(selected.row, nextScope)
              ? selected.row.ticker
              : undefined;
          select(
            ticker,
            nextScope,
            nextSort,
            ticker ? search.period : undefined,
          );
        }}
      />

      {partial && scope !== "watch" ? (
        <p className="text-sm text-muted-foreground" role="status">
          <Trans id="reviews.partialBook">
            Portfolio weights and sorting by weight are unavailable until all
            holdings have a price.
          </Trans>{" "}
          <Link to="/allocation" className="underline underline-offset-4">
            <Trans id="contribute.fixPrices">Review prices</Trans>
          </Link>
        </p>
      ) : null}

      {loading ? <PerformanceSkeleton /> : null}
      {allocation.error ? (
        <ErrorCard>{queryErrorMessage(allocation.error)}</ErrorCard>
      ) : results.error ? (
        <ErrorCard>{queryErrorMessage(results.error)}</ErrorCard>
      ) : null}

      {!loading && allocation.data && (results.data || results.error) ? (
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
                  {dueWeight !== null && dueWeight > 0 ? (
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
                  key={`${selected.row.ticker}-${selected.period}-${revision}`}
                  onPeriodChange={(period) =>
                    select(selected.row.ticker, scope, sort, period)
                  }
                  item={selected}
                  saving={saving}
                  onSave={(review) => {
                    upsertReview.mutate(review, {
                      onSuccess: () => {
                        setRevision((value) => value + 1);
                        // Notes and edits to older quarters stay on screen.
                        if (
                          review.grade !== null &&
                          selected.period === selected.cycle.period &&
                          selected.cycle.status === "due"
                        )
                          advance(review.ticker, true);
                      },
                    });
                  }}
                  onRemove={(review) =>
                    removeReview.mutate(review, {
                      onSuccess: () => setRevision((value) => value + 1),
                    })
                  }
                  onSkip={
                    due.length > 1 &&
                    selected.period === selected.cycle.period &&
                    selected.cycle.status === "due"
                      ? () => advance(selected.row.ticker)
                      : undefined
                  }
                />
              ) : total === 0 ? (
                <Card>
                  <CardContent className="py-12 text-center text-sm text-muted-foreground">
                    <Trans id="reviews.chooseManually">
                      No release dates are available. Select an asset to review
                      a quarter manually.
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
