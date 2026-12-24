import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, CircleCheck } from "lucide-react";
import { Fragment, useMemo } from "react";
import { AssetLink } from "@/components/asset-link";
import {
  ErrorCard,
  PerformanceSkeleton,
} from "@/components/performance/performance-primitives";
import { ReviewDesk } from "@/components/reviews/review-desk";
import { ReviewQueue } from "@/components/reviews/review-queue";
import type { ReviewItem } from "@/components/reviews/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { usePortfolioQueryInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import { formatWeight } from "@/lib/format";
import { ledgerToday } from "@/lib/ledger-day";
import { prefetchPortfolio, trpcQueryUtils } from "@/lib/route-prefetch";
import { queryErrorMessage } from "@/lib/trpcErrors";
import { useReviewMutations } from "@/lib/use-review-mutations";
import { reviewCycle } from "../../../../api/src/domain/review-cycle";

/** The results calendar moves in days, not minutes. */
const RESULTS_FRESH_MS = 30 * 60 * 1_000;

export const Route = createFileRoute("/_app/reviews")({
  validateSearch: (search: Record<string, unknown>): { ticker?: string } =>
    typeof search.ticker === "string"
      ? { ticker: search.ticker.toUpperCase() }
      : {},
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
  const today = ledgerToday();

  const { due, done, unscheduled } = useMemo(() => {
    const byTicker = new Map(
      results.data?.results.map((result) => [result.ticker, result]),
    );
    const items: ReviewItem[] = (allocation.data?.rows ?? [])
      .filter((row) => row.hasPosition)
      .map((row) => ({
        row,
        cycle: reviewCycle(row, byTicker.get(row.ticker), today),
      }))
      .sort(
        (a, b) => Number(b.row.currentWeight) - Number(a.row.currentWeight),
      );

    return {
      due: items.filter((item) => item.cycle.status === "due"),
      done: items.filter((item) => item.cycle.status === "done"),
      unscheduled: items.filter(
        (item) =>
          item.cycle.status === "unscheduled" && item.row.assetClass !== "cash",
      ),
    };
  }, [allocation.data, results.data, today]);

  const all = [...due, ...done];
  const selected =
    all.find((item) => item.row.ticker === search.ticker) ?? due[0] ?? null;
  const dueWeight = due.reduce(
    (sum, item) => sum + Number(item.row.currentWeight),
    0,
  );
  const loading = allocation.isPending || results.isPending;

  function select(ticker: string | undefined) {
    void navigate({ search: { ticker }, replace: true });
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
        <p className="max-w-2xl text-sm text-muted-foreground">
          <Trans id="reviews.subtitle">
            Four times a year your companies report. Read, grade from 0 to 10
            and move on: grades decide who fills first when you contribute.
          </Trans>
        </p>
      </header>

      {loading ? <PerformanceSkeleton /> : null}
      {allocation.error ? (
        <ErrorCard>{queryErrorMessage(allocation.error)}</ErrorCard>
      ) : results.error ? (
        <ErrorCard>{queryErrorMessage(results.error)}</ErrorCard>
      ) : null}

      {!loading && allocation.data && results.data ? (
        all.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              <Trans id="reviews.empty">
                No company you hold has a results calendar, so there is nothing
                to review here.
              </Trans>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <p className="font-medium">
                  <Trans id="reviews.progress">
                    {done.length} of {all.length} companies graded
                  </Trans>
                </p>
                {due.length > 0 ? (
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
                aria-valuemax={all.length}
                aria-valuenow={done.length}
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
                  style={{ width: `${(done.length / all.length) * 100}%` }}
                />
              </div>
            </div>

            <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
              <ReviewQueue
                due={due}
                done={done}
                selected={selected?.row.ticker ?? null}
                onSelect={select}
              />
              {selected ? (
                <ReviewDesk
                  key={`${selected.row.ticker}-${selected.cycle.period}`}
                  item={selected}
                  saving={upsertReview.isPending || removeReview.isPending}
                  onSave={(review) => {
                    upsertReview.mutate(review);
                    // A note without a grade is saved but stays in the queue.
                    if (review.grade !== null) advance(review.ticker);
                  }}
                  onRemove={removeReview.mutate}
                  onSkip={
                    due.length > 1 && selected.cycle.status === "due"
                      ? () => advance(selected.row.ticker)
                      : undefined
                  }
                />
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
                          Your next contribution already uses these grades. Come
                          back when the next results are out.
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

            {unscheduled.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {i18n._(
                  t({
                    id: "reviews.unscheduled",
                    message: plural(
                      { count: unscheduled.length },
                      {
                        one: "# asset has no results calendar and stays out of this list. If it is a company, grade it on its own page:",
                        other:
                          "# assets have no results calendar and stay out of this list. If one is a company, grade it on its own page:",
                      },
                    ),
                  }),
                )}{" "}
                {unscheduled.map((item, index) => (
                  <Fragment key={item.row.ticker}>
                    {index > 0 ? ", " : null}
                    <AssetLink
                      ticker={item.row.ticker}
                      className="text-foreground underline-offset-4 hover:underline"
                    />
                  </Fragment>
                ))}
              </p>
            ) : null}
          </>
        )
      ) : null}
    </div>
  );
}
