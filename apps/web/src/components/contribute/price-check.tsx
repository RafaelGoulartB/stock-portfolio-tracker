import { Trans } from "@lingui/react/macro";
import { CASH_TICKER, type QuoteObservation } from "@portifolio-tracker/shared";
import { RefreshCw } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { formatPreciseMoney, formatTradeDate } from "@/lib/format";
import type { AllocationData } from "./use-contribution-plan";

export function PriceSource({ quote }: { quote: QuoteObservation }) {
  if (quote.source === "manual")
    return (
      <span className="text-caution">
        <Trans id="prices.manual">Manual price · date unknown</Trans>
      </span>
    );
  return (
    <span className={quote.stale ? "text-caution" : undefined}>
      {quote.stale ? (
        <Trans id="prices.expired">Expired cache</Trans>
      ) : (
        <Trans id="prices.delayed">Delayed quote</Trans>
      )}
      {quote.asOf ? (
        <>
          {" "}
          · <time dateTime={quote.asOf}>{formatTradeDate(quote.asOf)}</time>
        </>
      ) : null}
    </span>
  );
}

export function PriceCheck({
  data,
  manualFx,
  busy,
  failed,
  onRefresh,
}: {
  data: AllocationData;
  manualFx: boolean;
  busy: boolean;
  failed: boolean;
  onRefresh: () => void;
}) {
  const listTitle = useId();
  const rows = data.rows.filter(
    (row) =>
      row.ticker !== CASH_TICKER &&
      (row.hasPosition || Number(row.targetWeight) > 0),
  );
  if (!rows.length) return null;

  const missing = rows.filter((row) => row.marketPrice === null).length;
  const manual = rows.filter(
    (row) => row.quoteObservation?.source === "manual",
  ).length;
  const expired = rows.filter((row) => row.quoteObservation?.stale).length;
  const days = rows.flatMap((row) => row.quoteObservation?.asOf ?? []).sort();
  const unchecked = rows
    .filter(
      (row) =>
        row.assetClass !== "fixed_income" &&
        Number(row.targetWeight) > 0 &&
        row.plan.yearChange === null,
    )
    .map((row) => row.ticker);
  const fx =
    data.fx.usdBrlRate &&
    rows.some((row) => row.currency !== data.summary.displayCurrency)
      ? data.fx.usdBrlRate
      : null;

  return (
    <div className="space-y-2 border-t pt-3 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <details className="min-w-0 flex-[1_1_14rem]">
          <summary className="cursor-pointer rounded py-1.5 leading-5 focus-visible:outline-2">
            <span id={listTitle} className="font-medium text-foreground">
              <Trans id="prices.used">Prices used</Trans>
            </span>
            {days[0] ? (
              <>
                {" "}
                ·{" "}
                <Trans id="prices.oldest">
                  Oldest quote {formatTradeDate(days[0])}
                </Trans>
              </>
            ) : null}
            {manual ? (
              <span className="text-caution">
                {" "}
                · <Trans id="prices.manualCount">Manual ({manual})</Trans>
              </span>
            ) : null}
            {expired ? (
              <span className="text-caution">
                {" "}
                · <Trans id="prices.expiredCount">Expired ({expired})</Trans>
              </span>
            ) : null}
            {missing ? (
              <span className="text-caution">
                {" "}
                · <Trans id="prices.missingCount">Missing ({missing})</Trans>
              </span>
            ) : null}
            {unchecked.length ? (
              <>
                {" "}
                ·{" "}
                <Trans id="prices.historyCount">
                  No 12-month check ({unchecked.length})
                </Trans>
              </>
            ) : null}
          </summary>
          <div className="space-y-2 py-2">
            <p>
              <Trans id="prices.verify">
                Confirm the actual prices with your broker. Refreshing market
                quotes does not update manual prices.
              </Trans>
            </p>
            <section
              aria-labelledby={listTitle}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need focus to scroll the price list in browsers without automatic scroll-region focus.
              tabIndex={0}
              className="max-h-60 overflow-auto overscroll-contain rounded pr-2 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <dl className="divide-y tabular-nums">
                {rows.map((row) => (
                  <div
                    key={row.ticker}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2"
                  >
                    <dt className="font-medium text-foreground wrap-anywhere">
                      {row.ticker}
                    </dt>
                    <dd className="flex flex-wrap justify-end gap-x-2 text-right">
                      {row.marketPrice ? (
                        <span className="text-foreground">
                          {formatPreciseMoney(row.marketPrice, row.currency)}
                        </span>
                      ) : (
                        <span className="text-caution">
                          <Trans id="prices.unavailable">No price</Trans>
                        </span>
                      )}
                      {row.quoteObservation ? (
                        <PriceSource quote={row.quoteObservation} />
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            {fx ? (
              <p>
                <Trans id="prices.fx">
                  US$1 = {formatPreciseMoney(fx, "BRL")}
                </Trans>{" "}
                ·{" "}
                {manualFx ? (
                  <Trans id="prices.manualFx">Manual rate</Trans>
                ) : (
                  <Trans id="prices.spot">Reference rate</Trans>
                )}
              </p>
            ) : null}
            {unchecked.length ? (
              <p className="wrap-anywhere">
                <Trans id="prices.history">
                  No 12-month price change is available for{" "}
                  {unchecked.join(", ")}. The rule that pauses purchases after a
                  large drop could not be checked for these assets.
                </Trans>
              </p>
            ) : null}
          </div>
        </details>
        {data.quotes.source === "manual" ? null : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-xs"
            disabled={busy}
            onClick={onRefresh}
          >
            <RefreshCw
              className={busy ? "animate-spin motion-reduce:animate-none" : ""}
              aria-hidden="true"
            />
            {busy ? (
              <Trans id="prices.updating">Updating…</Trans>
            ) : (
              <Trans id="prices.refresh">Refresh prices</Trans>
            )}
          </Button>
        )}
      </div>
      {failed ? (
        <p role="alert" className="text-caution">
          <Trans id="prices.failed">
            Refresh failed. The plan still uses the previous prices.
          </Trans>
        </p>
      ) : null}
    </div>
  );
}
