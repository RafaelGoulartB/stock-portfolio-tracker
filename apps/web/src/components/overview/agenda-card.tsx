import { Trans } from "@lingui/react/macro";
import type { AllocationRow, NextResult } from "@portifolio-tracker/shared";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { AssetLink } from "@/components/asset-link";
import { AssetLogo } from "@/components/asset-logo";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTradeDate, formatWeight } from "@/lib/format";

const MAX_ROWS = 6;

/** The next earnings releases of companies the user holds, soonest first. */
export function AgendaCard({
  rows,
  results,
  failed,
}: {
  rows: AllocationRow[];
  results: NextResult[] | null;
  failed: boolean;
}) {
  const upcoming = useMemo(() => {
    const held = new Map(
      rows.filter((row) => row.hasPosition).map((row) => [row.ticker, row]),
    );

    return (results ?? [])
      .flatMap((result) => {
        const row = held.get(result.ticker);
        return row ? [{ result, row }] : [];
      })
      .sort((a, b) => a.result.date.localeCompare(b.result.date))
      .slice(0, MAX_ROWS);
  }, [rows, results]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            <Trans id="overview.agendaTitle">Next results</Trans>
          </h2>
        </CardTitle>
        <CardDescription>
          <Trans id="overview.agendaDescription">
            When your companies report, so you can plan the reviews.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {results === null && !failed ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {failed ? (
              <Trans id="overview.agendaFailed">
                The results calendar could not be loaded.
              </Trans>
            ) : (
              <Trans id="overview.agendaUnknown">
                No upcoming dates are available for your holdings. Some
                companies may be missing from the calendar.
              </Trans>
            )}
          </p>
        ) : (
          <ul className="space-y-3">
            {upcoming.map(({ result, row }) => (
              <li
                key={result.ticker}
                className="flex items-center gap-3 text-sm"
              >
                <AssetLogo
                  ticker={row.ticker}
                  assetClass={row.assetClass}
                  currency={row.currency}
                />
                <div className="min-w-0 flex-1">
                  <AssetLink ticker={row.ticker} className="font-medium">
                    {row.ticker}
                  </AssetLink>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {row.plan.weight !== null ? (
                      <Trans id="overview.agendaWeight">
                        {formatWeight(row.plan.weight)} of the portfolio
                      </Trans>
                    ) : null}
                  </p>
                </div>
                <span className="text-right tabular-nums">
                  {formatTradeDate(result.date)}
                  {result.estimated ? (
                    <span className="block text-xs text-muted-foreground">
                      <Trans id="overview.agendaEstimated">estimated</Trans>
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link
          to="/reviews"
          className="mt-4 inline-block text-sm font-medium underline-offset-4 hover:underline"
        >
          <Trans id="overview.openReviews">Review companies</Trans>
        </Link>
      </CardContent>
    </Card>
  );
}
