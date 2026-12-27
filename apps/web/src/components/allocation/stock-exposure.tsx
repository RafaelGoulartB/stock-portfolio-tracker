import { Trans } from "@lingui/react/macro";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatWeightPrecise } from "@/lib/format";
import type {
  StockComparison,
  StockExposure,
} from "../../../../api/src/domain/exposure";

function StockSnapshot({
  label,
  value,
}: {
  label: ReactNode;
  value: StockExposure | null;
}) {
  return (
    <div className="space-y-1 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-medium">
        {value?.tickers.length ? (
          <span className="[overflow-wrap:anywhere]">{value.tickers[0]}</span>
        ) : null}
        <span className="tabular-nums">
          {value ? formatWeightPrecise(value.largest) : "—"}
        </span>
      </dd>
      {value && value.tickers.length > 1 ? (
        <dd className="flex flex-wrap items-baseline justify-between gap-x-2 text-muted-foreground">
          <span className="[overflow-wrap:anywhere]">
            {value.tickers.join(" + ")}
          </span>
          <span className="tabular-nums">
            {formatWeightPrecise(value.combined)}
          </span>
        </dd>
      ) : null}
    </div>
  );
}

export function StockExposureDetails({
  stocks,
  onTest,
}: {
  stocks: StockComparison | null;
  onTest?: (ticker: string) => void;
}) {
  if (!stocks) return null;
  const { today, after, target } = stocks;
  const primary = after?.tickers.length
    ? after
    : target?.tickers.length
      ? target
      : today;
  if (!primary?.tickers.length) return null;
  const leaders = new Set([today?.tickers[0], target?.tickers[0]]);
  return (
    <details className="group/stocks rounded-xl border px-3 text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-sm py-2.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="text-muted-foreground">
            {primary === after ? (
              <Trans id="stocks.after">
                Largest stock or BDR after the deposit
              </Trans>
            ) : primary === target ? (
              <Trans id="stocks.target">
                Largest stock or BDR at target weights
              </Trans>
            ) : (
              <Trans id="stocks.today">Largest stock or BDR today</Trans>
            )}
          </span>
          <span className="text-sm font-medium tabular-nums [overflow-wrap:anywhere]">
            {primary.tickers[0]} · {formatWeightPrecise(primary.largest)}
          </span>
        </span>
        <ChevronDown
          className="size-4 shrink-0 text-muted-foreground group-open/stocks:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="space-y-2 border-t pb-3">
        <dl className="divide-y">
          <StockSnapshot
            label={<Trans id="targets.colToday">Today</Trans>}
            value={today}
          />
          {after !== undefined ? (
            <StockSnapshot
              label={<Trans id="stocks.afterLabel">After the deposit</Trans>}
              value={after}
            />
          ) : null}
          <StockSnapshot
            label={<Trans id="targets.colTarget">Target</Trans>}
            value={target}
          />
        </dl>
        <p className="leading-relaxed text-muted-foreground">
          <Trans id="stocks.scope">
            The largest stock or BDR and the sum of up to three leaders as a
            share of your whole portfolio, including cash. Each ticker counts
            separately, even for the same company. Holdings inside funds are
            excluded from the ranking.
          </Trans>
        </p>
        {onTest ? (
          <div className="flex flex-wrap gap-2">
            {[...leaders].map((ticker) =>
              ticker ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  key={ticker}
                  className="h-auto min-h-9 max-w-full whitespace-normal py-1.5 [overflow-wrap:anywhere]"
                  onClick={() => onTest(ticker)}
                >
                  <Trans id="stocks.test">Test a drop in {ticker}</Trans>
                </Button>
              ) : null,
            )}
          </div>
        ) : null}
      </div>
    </details>
  );
}
