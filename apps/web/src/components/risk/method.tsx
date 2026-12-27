import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { RISK_GROUP_MIN_CORRELATION } from "@portifolio-tracker/shared";
import { formatTradeDate } from "@/lib/format";
import type { RiskMeasurement } from "./types";

export function RiskMethod({ measurement }: { measurement: RiskMeasurement }) {
  const { i18n } = useLingui();
  const from = formatTradeDate(measurement.from);
  const to = formatTradeDate(measurement.to);
  const weeks = measurement.weeks;
  const link = new Intl.NumberFormat(i18n.locale).format(
    RISK_GROUP_MIN_CORRELATION,
  );

  return (
    <details className="text-xs text-muted-foreground">
      <summary className="w-fit cursor-pointer rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <Trans id="risk.methodTitle">How this is calculated</Trans>
      </summary>
      <ul className="mt-2 max-w-3xl list-disc space-y-1.5 pl-4">
        <li>
          <Trans id="risk.methodWindow">
            {weeks} weeks, from {from} to {to}, using the last price of each
            week and that week&apos;s USD/BRL rate. Every week starts with the
            proportions you have today, cash included.
          </Trans>
        </li>
        <li>
          <Trans id="risk.methodSwings">
            The size of the swings is the annualized standard deviation of the
            weekly returns (volatility). The share of each holding is its
            contribution to that number (covariance with the portfolio), and the
            shares add up to 100%.
          </Trans>
        </li>
        <li>
          <Trans id="risk.methodTogether">
            A group forms only when every pair in it is strongly linked across
            all the weeks (rank correlation of {link} or more), so one bad week
            is not enough. Holdings in the other currency also share the swings
            of the exchange rate.
          </Trans>
        </li>
        <li>
          <Trans id="risk.methodStress">
            The estimates come from a single regression on the Ibovespa, the S&P
            500 and the dollar, so a fall they share is not counted twice.
          </Trans>
        </li>
        <li>
          <Trans id="risk.methodDividends">
            Prices do not include dividends, which makes the falls look slightly
            deeper than they were.
          </Trans>
        </li>
      </ul>
    </details>
  );
}
