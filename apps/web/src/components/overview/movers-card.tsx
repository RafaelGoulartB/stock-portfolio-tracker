import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { AssetLink } from "@/components/asset-link";
import type { DailyData } from "@/components/daily/types";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatSignedMoney,
  formatSignedPercentPrecise,
  pnlClassName,
} from "@/lib/format";
import { cn } from "@/lib/utils";

const MAX_ROWS = 6;

/** The assets that moved the portfolio's value the most today, in money. */
export function MoversCard({
  daily,
  failed,
}: {
  daily: DailyData | undefined;
  failed: boolean;
}) {
  const movers = useMemo(
    () =>
      (daily?.positions ?? [])
        .flatMap((position) =>
          position.dailyChange !== null &&
          position.dailyChangePercent !== null &&
          Number(position.dailyChange) !== 0
            ? [
                {
                  ticker: position.ticker,
                  change: position.dailyChange,
                  percent: position.dailyChangePercent,
                },
              ]
            : [],
        )
        .sort((a, b) => Math.abs(Number(b.change)) - Math.abs(Number(a.change)))
        .slice(0, MAX_ROWS),
    [daily],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            <Trans id="overview.moversTitle">What moved today</Trans>
          </h2>
        </CardTitle>
        <CardDescription>
          <Trans id="overview.moversDescription">
            Ranked by money, not percent. One day says little about a thesis.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {!daily && !failed ? (
          <div className="space-y-3">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        ) : movers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {failed ? (
              <Trans id="overview.moversFailed">
                Today&apos;s changes could not be loaded.
              </Trans>
            ) : (
              <Trans id="overview.moversEmpty">
                Nothing moved since the previous close.
              </Trans>
            )}
          </p>
        ) : (
          <ul className="space-y-2.5">
            {movers.map((mover) => (
              <li
                key={mover.ticker}
                className="flex items-baseline gap-3 text-sm tabular-nums"
              >
                <AssetLink ticker={mover.ticker} className="font-medium">
                  {mover.ticker}
                </AssetLink>
                <span className={cn("ml-auto", pnlClassName(mover.percent))}>
                  {formatSignedPercentPrecise(mover.percent)}
                </span>
                <span
                  className={cn("w-28 text-right", pnlClassName(mover.change))}
                >
                  {formatSignedMoney(
                    mover.change,
                    daily?.summary.displayCurrency,
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <CardFooter>
        <Link
          to="/daily"
          className="text-sm font-medium underline-offset-4 hover:underline"
        >
          <Trans id="overview.moversLink">See the whole day</Trans>
        </Link>
      </CardFooter>
    </Card>
  );
}
