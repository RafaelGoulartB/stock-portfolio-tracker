import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { CASH_TICKER, tickerSchema } from "@portifolio-tracker/shared";
import {
  Link,
  useNavigate,
  useParams,
  useRouter,
} from "@tanstack/react-router";
import { ArrowLeft, Pause } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import {
  pauseReason,
  planReason,
  reviewNote,
  scaledTarget,
} from "@/components/allocation/allocation-table";
import { AssetDetailChart } from "@/components/allocation/asset-detail-chart";
import { AssetMovements } from "@/components/allocation/asset-movements";
import { AssetReviews } from "@/components/allocation/asset-reviews";
import { AssetSplits } from "@/components/allocation/asset-splits";
import { AssetClassLabel, CurrencyBadge } from "@/components/asset-labels";
import { AssetLogo } from "@/components/asset-logo";
import { ExternalAssetLinksMenu } from "@/components/external-asset-links-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAllocationListInput } from "@/lib/allocation-query";
import { trpc } from "@/lib/api";
import {
  formatMoney,
  formatPercentAxis,
  formatQuantity,
  formatSignedWeightPrecise,
  formatTradeDate,
  formatWeightPrecise,
  pnlClassName,
} from "@/lib/format";
import { useFxQuote } from "@/lib/fx";
import { formatDecimalInput } from "@/lib/numeric-input";
import { formatQuarterTitle, toQuarter } from "@/lib/quarters";
import { isFxRateRequired, queryErrorMessage } from "@/lib/trpcErrors";
import { useReviewMutations } from "@/lib/use-review-mutations";
import { cn } from "@/lib/utils";
import { TradeComparison } from "./trade-comparison";

export function AssetDetailPage() {
  const { i18n } = useLingui();
  const router = useRouter();
  const navigate = useNavigate();
  const { ticker: rawTicker } = useParams({ strict: false }) as {
    ticker: string;
  };
  const parsedTicker = tickerSchema.safeParse(rawTicker);
  const ticker = parsedTicker.success
    ? parsedTicker.data
    : rawTicker.toUpperCase();
  const fx = useFxQuote();

  const queryInput = useAllocationListInput();

  const allocation = trpc.allocation.list.useQuery(queryInput);
  const history = trpc.allocation.history.useQuery(
    {
      ...queryInput,
      ticker,
    },
    { enabled: parsedTicker.success },
  );
  const ledger = trpc.transactions.forTicker.useQuery(
    { ticker },
    { enabled: parsedTicker.success },
  );
  // The splits panel mounts only once the ledger shows trades; asking for its
  // list now puts it in the same request instead of a second round trip.
  trpc.corporateActions.list.useQuery(
    { ticker },
    { enabled: parsedTicker.success },
  );
  const { upsertReview, removeReview } = useReviewMutations(queryInput);

  const waitingForRate =
    !!allocation.error && isFxRateRequired(allocation.error) && fx.isPending;
  const row = allocation.data?.rows.find((entry) => entry.ticker === ticker);
  const reviews = useMemo(
    () =>
      [...(row?.reviews ?? [])].sort((a, b) =>
        b.period.localeCompare(a.period),
      ),
    [row],
  );

  function goBack() {
    if (router.history.canGoBack()) {
      router.history.back();
      return;
    }

    void navigate({ to: "/allocation" });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="ghost" size="sm" onClick={goBack}>
          <ArrowLeft aria-hidden="true" />
          <Trans id="allocation.detailBack">Back</Trans>
        </Button>
      </div>

      {allocation.isPending || waitingForRate ? (
        <div className="space-y-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      ) : null}

      {allocation.error && !waitingForRate ? (
        <p className="text-sm text-destructive">
          {queryErrorMessage(allocation.error)}
        </p>
      ) : null}

      {allocation.data && (!row || !parsedTicker.success) ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            <Trans id="allocation.detailMissing">
              No details are available for {ticker}.
            </Trans>
          </CardContent>
        </Card>
      ) : null}

      {row && parsedTicker.success ? (
        <>
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <AssetLogo
                ticker={row.ticker}
                assetClass={row.assetClass}
                currency={row.currency}
                className="size-10"
              />
              <h1 className="text-2xl font-semibold tracking-tight">
                {row.ticker}
              </h1>
              <ExternalAssetLinksMenu
                ticker={row.ticker}
                assetClass={row.assetClass}
                currency={row.currency}
              />
              {row.hasPosition ? null : (
                <Badge variant="outline">
                  <Trans id="allocation.watchBadge">Watch</Trans>
                </Badge>
              )}
              <Badge variant="secondary">
                <AssetClassLabel assetClass={row.assetClass} />
              </Badge>
              <CurrencyBadge currency={row.currency} />
              {allocation.data && !allocation.error ? (
                <TradeComparison data={allocation.data} row={row} />
              ) : null}
            </div>
            <p className="max-w-3xl text-sm text-muted-foreground">
              {planReason(row, i18n)}
            </p>
            {row.plan.pause !== null ? (
              <p className="flex max-w-3xl items-start gap-2 text-sm">
                <Pause
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>
                  <Trans id="allocation.detailPaused">
                    New contributions are on hold.
                  </Trans>{" "}
                  {pauseReason(row.plan.pause, i18n)}
                </span>
              </p>
            ) : null}
            {reviewNote(row, i18n) !== null ? (
              <p className="max-w-3xl text-sm text-amber-600 dark:text-amber-400">
                {reviewNote(row, i18n)}
              </p>
            ) : null}
          </header>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat
              label={i18n._(t({ id: "allocation.colValue", message: "Value" }))}
              value={
                row.marketValue === null
                  ? "—"
                  : formatMoney(row.marketValue, row.displayCurrency)
              }
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.detailPrice", message: "Market" }),
              )}
              value={
                row.marketPrice === null
                  ? "—"
                  : formatMoney(row.marketPrice, row.currency)
              }
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.colFairValue", message: "Fair value" }),
              )}
              value={
                row.fairValue === null
                  ? "—"
                  : formatMoney(row.fairValue, row.currency)
              }
              hint={
                row.fairValuePeriod
                  ? formatQuarterTitle(toQuarter(row.fairValuePeriod))
                  : undefined
              }
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.colDiscount", message: "Discount" }),
              )}
              value={
                row.discount === null
                  ? "—"
                  : formatSignedWeightPrecise(row.discount)
              }
              className={row.discount ? pnlClassName(row.discount) : undefined}
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.colTarget", message: "Target" }),
              )}
              value={
                row.targetWeight === null
                  ? "—"
                  : formatWeightPrecise(row.targetWeight)
              }
              hint={
                scaledTarget(row) === null
                  ? undefined
                  : i18n._(
                      t({
                        id: "allocation.detailTargetScaled",
                        message: `reads ${scaledTarget(row)}, so that targets add up to 100%`,
                      }),
                    )
              }
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.colCurrent", message: "Current" }),
              )}
              value={
                row.plan.weight === null
                  ? "—"
                  : formatWeightPrecise(row.plan.weight)
              }
            />
            <Stat
              label={i18n._(t({ id: "allocation.colFill", message: "Filled" }))}
              value={
                row.plan.fill === null
                  ? "—"
                  : formatPercentAxis(
                      Math.round(Number(row.plan.fill) * 100) / 100,
                    )
              }
              hint={
                row.plan.gap === null
                  ? undefined
                  : i18n._(
                      t({
                        id: "allocation.detailGap",
                        message: `${formatSignedWeightPrecise(row.plan.gap)} to the target`,
                      }),
                    )
              }
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.detailYear", message: "12 months" }),
              )}
              value={
                row.plan.yearChange === null
                  ? "—"
                  : formatSignedWeightPrecise(row.plan.yearChange)
              }
              className={
                row.plan.yearChange
                  ? pnlClassName(row.plan.yearChange)
                  : undefined
              }
            />
            <Stat
              label={i18n._(t({ id: "allocation.colGrade", message: "Grade" }))}
              value={
                row.averageGrade === null
                  ? "—"
                  : formatDecimalInput(row.averageGrade, i18n.locale)
              }
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.colQuantity", message: "Shares" }),
              )}
              value={row.hasPosition ? formatQuantity(row.quantity) : "—"}
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.colLastBuy", message: "Last buy" }),
              )}
              value={
                row.lastContributionAt === null
                  ? "—"
                  : formatTradeDate(row.lastContributionAt)
              }
            />
            <Stat
              label={i18n._(
                t({ id: "allocation.detailAvgPrice", message: "Average cost" }),
              )}
              value={
                row.hasPosition
                  ? formatMoney(row.averagePrice, row.currency)
                  : "—"
              }
            />
          </dl>

          {history.isPending ? <Skeleton className="h-72 w-full" /> : null}
          {history.error ? (
            <p className="text-sm text-destructive">
              {queryErrorMessage(history.error)}
            </p>
          ) : null}
          {history.data ? (
            <AssetDetailChart
              series={history.data.series}
              currency={history.data.currency}
            />
          ) : null}

          {row.ticker !== CASH_TICKER ? (
            <Button type="button" asChild variant="outline" size="sm">
              <Link
                to="/reviews"
                search={{
                  ticker: row.ticker,
                  scope: row.hasPosition ? undefined : "watch",
                }}
              >
                <Trans id="reviews.openManual">Review a quarter</Trans>
              </Link>
            </Button>
          ) : null}

          {reviews.length === 0 ? (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold tracking-tight">
                <Trans id="allocation.detailReviews">Quarterly reviews</Trans>
              </h2>
              <p className="text-sm text-muted-foreground">
                <Trans id="allocation.detailReviewsEmpty">
                  No grades, notes or fair values have been added yet.
                </Trans>
              </p>
            </section>
          ) : (
            <AssetReviews
              reviews={reviews}
              row={row}
              series={history.data?.series}
              locale={i18n.locale}
              saving={upsertReview.isPending || removeReview.isPending}
              onSave={upsertReview.mutate}
              onRemove={removeReview.mutate}
            />
          )}

          {ledger.isPending ? <Skeleton className="h-72 w-full" /> : null}
          {ledger.error ? (
            <p className="text-sm text-destructive">
              {queryErrorMessage(ledger.error)}
            </p>
          ) : null}
          {ledger.data ? (
            <AssetMovements row={row} ledger={ledger.data} />
          ) : null}
          {ledger.data && ledger.data.trades.length > 0 ? (
            <AssetSplits ticker={ticker} currency={ledger.data.currency} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  className?: string;
}): ReactNode {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-sm font-medium tabular-nums", className)}>
        {value}
      </dd>
      {hint ? (
        <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
