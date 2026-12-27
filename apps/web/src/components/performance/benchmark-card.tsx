import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type BenchmarkId,
  US_DIVIDEND_WITHHOLDING_RATE,
} from "@portifolio-tracker/shared";
import { ArrowDown, ArrowUp, Equal, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type CurrencyCode,
  formatMoney,
  formatPercentAxis,
  formatSignedPercent,
  formatTradeDate,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  BENCHMARK_NAMES,
  type BenchmarkData,
  type BenchmarkResult,
  type ComparedBenchmark,
  isCompared,
} from "./benchmarks";
import { fullMonthLabel, signedOrZero } from "./types";

type Side = "above" | "below" | "level";

/** The side the reader sees: a gap that prints as 0.0 is level. */
function sideOf(difference: string): Side {
  const points = Math.round(Number(difference) * 1_000);

  return points === 0 ? "level" : points > 0 ? "above" : "below";
}

/** Percentage points between two returns, without a sign. */
function formatPoints(difference: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(Number(difference)) * 100);
}

const SIDE_STYLE = {
  above: { Icon: ArrowUp, className: "text-gain" },
  below: { Icon: ArrowDown, className: "text-loss" },
  level: { Icon: Equal, className: "text-muted-foreground" },
} as const;

/**
 * Whether the portfolio beat what a Brazilian investor could have had
 * instead. It loads on its own, so the page never waits for a benchmark.
 */
export function BenchmarkCard({
  data,
  estimated,
  failed,
  retrying,
  onRetry,
}: {
  data: BenchmarkData | undefined;
  estimated: boolean;
  failed: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  if (!data) {
    return failed ? (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            <Trans id="performance.benchmarksFailed">
              Could not compare your portfolio with the benchmarks. The rest of
              this page is not affected.
            </Trans>
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            disabled={retrying}
          >
            <RefreshCw
              className={cn("size-4", retrying && "animate-spin")}
              aria-hidden="true"
            />
            <Trans id="performance.benchmarksRetry">Try again</Trans>
          </Button>
        </CardContent>
      </Card>
    ) : (
      <BenchmarkSkeleton />
    );
  }

  const compared = data.benchmarks.filter(isCompared);
  const lead = compared[0];
  const today = compared.find((entry) => entry.complete)?.sameCashFlow;
  const comparedValue =
    today && formatMoney(today.portfolioValue, data.displayCurrency);

  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <CardTitle className="text-lg leading-snug text-balance">
          {estimated && lead ? (
            <Trans id="performance.estimatedComparison">
              Comparison with estimated prices
            </Trans>
          ) : lead ? (
            <Headline lead={lead} />
          ) : (
            <Trans id="performance.benchmarksNone">
              No benchmark to compare with right now
            </Trans>
          )}
        </CardTitle>
        <CardDescription>
          <PortfolioLine data={data} />
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <BenchmarkTable data={data} />
        <div className="space-y-2 text-xs text-muted-foreground">
          <ComparedSince data={data} />
          {comparedValue ? (
            <p>
              <Trans id="performance.comparedValue">
                Compared part of your portfolio: {comparedValue} today, without
                cash and fixed income.
              </Trans>
            </p>
          ) : null}
          <DividendNote data={data} />
          <Method data={data} />
        </div>
      </CardContent>
    </Card>
  );
}

/** Comparison in words; the numbers behind it are in the table. */
function Headline({ lead }: { lead: ComparedBenchmark }) {
  const { i18n } = useLingui();
  const name = BENCHMARK_NAMES[lead.id];
  const points = formatPoints(lead.difference, i18n.locale);
  const side = sideOf(lead.difference);

  if (side === "level") {
    return (
      <Trans id="performance.benchmarkLevel">
        Your portfolio is level with the {name} in this window
      </Trans>
    );
  }

  return side === "above" ? (
    <Trans id="performance.benchmarkAbove">
      Your portfolio is {points} p.p. above the {name} in this window
    </Trans>
  ) : (
    <Trans id="performance.benchmarkBelow">
      Your portfolio is {points} p.p. below the {name} in this window
    </Trans>
  );
}

function PortfolioLine({ data }: { data: BenchmarkData }) {
  const price =
    data.price.return == null ? null : formatSignedPercent(data.price.return);

  if (price == null) {
    return (
      <Trans id="performance.benchmarkNoReturn">
        Your portfolio has no return to compare in this window yet.
      </Trans>
    );
  }

  if (data.total?.return == null) {
    return (
      <Trans id="performance.benchmarkPriceOnly">
        It returned {price} counting prices only, without dividends.
      </Trans>
    );
  }

  const total = formatSignedPercent(data.total.return);

  return (
    <Trans id="performance.benchmarkTotal">
      It returned {total} with estimated dividends, or {price} counting prices
      only.
    </Trans>
  );
}

/** Shown when the window opens before the portfolio has any return. */
function ComparedSince({ data }: { data: BenchmarkData }) {
  const { i18n } = useLingui();
  const first = data.price.months.findIndex(
    (month) => month.cumulativeReturn != null,
  );

  if (first <= 0) {
    return null;
  }

  const since = fullMonthLabel(data.price.months[first].key, i18n.locale);

  return (
    <p className="font-medium text-foreground">
      <Trans id="performance.comparedSince">
        Your portfolio has returns only since {since}, so both sides are
        compared from that month on.
      </Trans>
    </p>
  );
}

function BenchmarkTable({ data }: { data: BenchmarkData }) {
  return (
    <Table className="[&_td]:px-1.5 [&_td]:py-3 [&_td]:align-top [&_td]:whitespace-normal [&_th]:h-auto [&_th]:px-1.5 [&_th]:pb-2 [&_th]:align-bottom [&_th]:whitespace-normal sm:[&_td]:px-2 sm:[&_th]:px-2">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="text-muted-foreground">
            <Trans id="performance.colBenchmark">Benchmark</Trans>
          </TableHead>
          <TableHead className="hidden text-right text-muted-foreground sm:table-cell">
            <Trans id="performance.colBenchmarkReturn">Its return</Trans>
          </TableHead>
          <TableHead className="text-right text-muted-foreground">
            <Trans id="performance.colBenchmarkGap">Your portfolio</Trans>
          </TableHead>
          <TableHead className="text-right text-muted-foreground">
            <Trans id="performance.colSameMoney">
              With the same money, on the same days
            </Trans>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody data-striped="false">
        {data.benchmarks.map((entry) => (
          <BenchmarkRow
            key={entry.id}
            entry={entry}
            currency={data.displayCurrency}
          />
        ))}
      </TableBody>
    </Table>
  );
}

function BenchmarkRow({
  entry,
  currency,
}: {
  entry: BenchmarkResult;
  currency: CurrencyCode;
}) {
  const { i18n } = useLingui();
  const name = (
    <>
      <p className="font-medium">{BENCHMARK_NAMES[entry.id]}</p>
      <p className="text-xs text-muted-foreground">
        <BenchmarkMeaning id={entry.id} />
      </p>
    </>
  );

  if (!isCompared(entry)) {
    return (
      <TableRow className="hover:bg-transparent">
        <TableCell>{name}</TableCell>
        <TableCell className="hidden sm:table-cell" />
        <TableCell
          colSpan={2}
          className="text-right text-sm text-muted-foreground"
        >
          {entry.reason === "fx" ? (
            <Trans id="performance.benchmarkNeedsRate">
              Needs a USD/BRL rate
            </Trans>
          ) : entry.reason === "no_data" ? (
            <Trans id="performance.benchmarkNoData">
              No data for this window
            </Trans>
          ) : (
            <Trans id="performance.benchmarkUnavailable">
              Unavailable right now
            </Trans>
          )}
        </TableCell>
      </TableRow>
    );
  }

  const benchmarkReturn = formatSignedPercent(entry.benchmarkReturn);
  const same = entry.sameCashFlow;
  const through = fullMonthLabel(entry.through, i18n.locale);
  const portfolioThen = formatSignedPercent(entry.portfolioReturn);

  return (
    <TableRow className="hover:bg-transparent">
      <TableCell>
        {name}
        <p className="mt-0.5 font-medium tabular-nums sm:hidden">
          {benchmarkReturn}
        </p>
        {entry.complete ? null : (
          <p className="mt-0.5 text-xs text-muted-foreground">
            <Trans id="performance.benchmarkThrough">
              Published through {through}. Your portfolio was at {portfolioThen}
              .
            </Trans>
          </p>
        )}
      </TableCell>
      <TableCell className="hidden text-right font-medium tabular-nums sm:table-cell">
        {benchmarkReturn}
      </TableCell>
      <TableCell className="text-right">
        <Gap
          side={sideOf(entry.difference)}
          value={
            <Trans id="performance.points">
              {formatPoints(entry.difference, i18n.locale)} p.p.
            </Trans>
          }
        />
      </TableCell>
      <TableCell className="text-right">
        {same ? (
          <>
            <span
              className={cn(
                "font-medium tabular-nums",
                Number(same.difference) === 0
                  ? "text-muted-foreground"
                  : Number(same.difference) > 0
                    ? "text-gain"
                    : "text-loss",
              )}
            >
              {signedOrZero(same.difference, currency)}
            </span>
            <p className="text-xs text-muted-foreground tabular-nums">
              {entry.complete ? (
                <Trans id="performance.sameMoneyValue">
                  You would have {formatMoney(same.benchmarkValue, currency)}
                </Trans>
              ) : (
                <Trans id="performance.sameMoneyValueOn">
                  You would have {formatMoney(same.benchmarkValue, currency)} on{" "}
                  {formatTradeDate(entry.asOf)}
                </Trans>
              )}
            </p>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            <Trans id="performance.sameMoneyUnknown">
              Cannot be calculated for these trades
            </Trans>
          </span>
        )}
      </TableCell>
    </TableRow>
  );
}

function Gap({ side, value }: { side: Side; value: ReactNode }) {
  const { Icon, className } = SIDE_STYLE[side];

  return (
    <>
      <span
        className={cn(
          "flex items-center justify-end gap-1 font-medium whitespace-nowrap tabular-nums",
          className,
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
        {value}
      </span>
      <p className="text-xs text-muted-foreground">
        {side === "above" ? (
          <Trans id="performance.sideAbove">above</Trans>
        ) : side === "below" ? (
          <Trans id="performance.sideBelow">below</Trans>
        ) : (
          <Trans id="performance.sideLevel">level</Trans>
        )}
      </p>
    </>
  );
}

function BenchmarkMeaning({ id }: { id: BenchmarkId }) {
  switch (id) {
    case "cdi":
      return (
        <Trans id="performance.meaningCdi">Low-risk Brazilian income</Trans>
      );
    case "ibovespa":
      return <Trans id="performance.meaningIbovespa">Brazilian stocks</Trans>;
    case "sp500":
      return (
        <Trans id="performance.meaningSp500">
          US stocks, with dividends and the dollar
        </Trans>
      );
    case "ipca":
      return <Trans id="performance.meaningIpca">Brazilian inflation</Trans>;
  }
}

/** What the portfolio side of the comparison does and does not include. */
function DividendNote({ data }: { data: BenchmarkData }) {
  const { dividends, displayCurrency } = data;
  const received = formatMoney(dividends.received, displayCurrency);
  const withheld = formatMoney(dividends.maxUsWithholding, displayCurrency);
  const rate = formatPercentAxis(Number(US_DIVIDEND_WITHHOLDING_RATE));
  const missing = dividends.missing.join(", ");

  if (dividends.status === "unavailable") {
    return (
      <p className="font-medium text-foreground">
        <Trans id="performance.dividendsUnavailable">
          Dividend data is unavailable right now, so this comparison leaves your
          dividends out while the benchmarks keep theirs. Your real result is
          likely better than shown.
        </Trans>
      </p>
    );
  }

  return (
    <>
      <p>
        <Trans id="performance.dividendsIncluded">
          Counts {received} in dividends, estimated from public data and your
          holdings, before tax.
        </Trans>{" "}
        {Number(dividends.maxUsWithholding) > 0 ? (
          <Trans id="performance.dividendsWithholding">
            The US usually keeps {rate} of its dividends, up to {withheld} of
            this amount.
          </Trans>
        ) : null}
      </p>
      {missing ? (
        <p className="font-medium text-foreground">
          <Trans id="performance.dividendsMissing">
            No dividend data for {missing}. Their dividends are left out, so
            your real result may be better than shown.
          </Trans>
        </p>
      ) : null}
    </>
  );
}

function Method({ data }: { data: BenchmarkData }) {
  const silent = data.dividends.silent.join(", ");

  return (
    <details className="group">
      <summary className="w-fit cursor-pointer rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <Trans id="performance.methodTitle">How this is calculated</Trans>
      </summary>
      <ul className="mt-2 max-w-3xl list-disc space-y-1.5 pl-4">
        <li>
          <Trans id="performance.methodReturn">
            The percentages ignore the size and timing of your contributions.
            Both sides use the same month ends, and the current month counts up
            to today.
          </Trans>
        </li>
        <li>
          <Trans id="performance.methodSameMoney">
            The money column puts what you had on{" "}
            {formatTradeDate(data.baselineAsOf)}, and every purchase and sale
            since, into the benchmark on the same day. Dividends leave both
            sides on the day you received them. The difference is what your
            portfolio is worth minus what the benchmark would be worth.
          </Trans>
        </li>
        <li>
          <Trans id="performance.methodDividends">
            Dividends count on the payment date when it is known, otherwise on
            the day the share started trading without them. They are estimates,
            not confirmed credits.
          </Trans>
        </li>
        <li>
          <Trans id="performance.methodScope">
            Cash and fixed income are not part of this comparison. No side
            discounts income tax, and the benchmarks have no fees.
          </Trans>
        </li>
        <li>
          {data.displayCurrency === "BRL" ? (
            <Trans id="performance.methodCurrencyBrl">
              The S&P 500 is converted to reais day by day, so it gains when the
              dollar rises.
            </Trans>
          ) : (
            <Trans id="performance.methodCurrencyUsd">
              The CDI, the Ibovespa and the IPCA are converted to dollars day by
              day, so they lose when the dollar rises.
            </Trans>
          )}{" "}
          {data.flatFx ? (
            <Trans id="performance.methodFlatRate">
              With your manual rate, the same for every day, the currency move
              is not included.
            </Trans>
          ) : null}
        </li>
        {silent ? (
          <li>
            <Trans id="performance.methodSilent">
              No dividends found in this window for {silent}. They may simply
              not have paid any.
            </Trans>
          </li>
        ) : null}
      </ul>
      <p className="mt-2">
        <Trans id="performance.methodSources">
          Sources: Banco Central do Brasil (CDI and IPCA) and Yahoo Finance
          (Ibovespa and S&P 500). Latest data:
        </Trans>{" "}
        {data.benchmarks
          .filter(isCompared)
          .map((entry) => `${BENCHMARK_NAMES[entry.id]} ${latestOf(entry)}`)
          .join(" · ")}
      </p>
    </details>
  );
}

/** A monthly rate is dated on the first of its month, so only that is shown. */
function latestOf(entry: ComparedBenchmark): string {
  return entry.id === "ipca"
    ? entry.dataAsOf.slice(0, 7).split("-").reverse().join("/")
    : formatTradeDate(entry.dataAsOf);
}

function BenchmarkSkeleton() {
  const { i18n } = useLingui();

  return (
    <Card
      role="status"
      aria-label={i18n._(
        t({
          id: "performance.benchmarksLoading",
          message: "Comparing with the benchmarks",
        }),
      )}
    >
      <CardHeader>
        <Skeleton className="h-6 w-80 max-w-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </CardHeader>
      <CardContent className="space-y-4">
        {[0, 1, 2, 3].map((row) => (
          <Skeleton key={row} className="h-10 w-full" />
        ))}
      </CardContent>
    </Card>
  );
}
