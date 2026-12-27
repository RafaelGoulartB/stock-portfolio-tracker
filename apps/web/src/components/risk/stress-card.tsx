import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { RISK_SHOCKS, type RiskShockId } from "@portifolio-tracker/shared";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { type CurrencyCode, formatSignedPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  plainPercent,
  type RiskMeasurement,
  roundSignedMoney,
  roundSignedPercent,
} from "./types";

type Shock = RiskMeasurement["stress"]["shocks"][number];

/** What a market fall would do, from how the mix reacted in the window. */
export function StressCard({
  measurement,
  currency,
}: {
  measurement: RiskMeasurement;
  currency: CurrencyCode;
}) {
  const { i18n } = useLingui();
  const { shocks, explained } = measurement.stress;
  const scale = Math.max(
    0.01,
    ...shocks.map(({ result }) => Math.abs(Number(result?.percent ?? 0))),
  );
  const share = explained && plainPercent(explained, i18n.locale, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="leading-snug">
          <h2>
            <Trans id="risk.stressTitle">If the market falls hard</Trans>
          </h2>
        </CardTitle>
        <CardDescription className="max-w-3xl">
          <Trans id="risk.stressDescription">
            Estimates from how today&apos;s mix reacted in the last two years,
            changing one thing at a time. They are not forecasts, and a real
            crisis can be worse.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
          {shocks.map((shock) => (
            <ShockRow
              key={shock.id}
              shock={shock}
              scale={scale}
              currency={currency}
            />
          ))}
        </ul>
        {share ? (
          <p className="max-w-3xl text-xs text-muted-foreground">
            <Trans id="risk.stressExplained">
              The Ibovespa, the S&P 500 and the dollar explain {share} of the
              weekly swings of today&apos;s mix. The rest comes from the
              companies themselves and is not in these estimates.
            </Trans>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ShockRow({
  shock,
  scale,
  currency,
}: {
  shock: Shock;
  scale: number;
  currency: CurrencyCode;
}) {
  const { i18n } = useLingui();
  const { id, result, currencyOnly } = shock;
  const loss = Number(result?.percent ?? 0) < 0;
  const conversion = currencyOnly && formatSignedPercent(currencyOnly);

  return (
    <li>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-sm font-medium">
          <ShockName id={id} />
        </span>
        {result ? (
          <span className="shrink-0 text-sm tabular-nums">
            <span
              className={cn("font-medium", loss ? "text-loss" : "text-gain")}
            >
              {roundSignedPercent(result.percent, i18n.locale)}
            </span>{" "}
            <span className="text-muted-foreground">
              {roundSignedMoney(result.money, currency, i18n.locale)}
            </span>
          </span>
        ) : (
          <span className="shrink-0 text-sm text-muted-foreground">
            <Trans id="overview.unavailable">Unavailable</Trans>
          </span>
        )}
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"
        aria-hidden="true"
      >
        {result ? (
          <div
            className={cn(
              "h-full rounded-r-full",
              loss ? "bg-loss" : "bg-gain",
            )}
            style={{
              width: `${(Math.abs(Number(result.percent)) / scale) * 100}%`,
            }}
          />
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {result === null ? (
          <Trans id="risk.shockNoData">
            The history this estimate needs is unavailable right now.
          </Trans>
        ) : id === "ibovespa" ? (
          <Trans id="risk.shockIbovespaHint">
            With US stocks and the dollar standing still
          </Trans>
        ) : id === "sp500" ? (
          <Trans id="risk.shockSp500Hint">
            With Brazilian stocks and the dollar standing still
          </Trans>
        ) : id === "bothMarkets" && currency === "USD" ? (
          <Trans id="risk.shockBothHintUsd">
            With the dollar standing still. In past crises it often rose, which
            deepens the loss in dollars
          </Trans>
        ) : id === "bothMarkets" ? (
          <Trans id="risk.shockBothHint">
            With the dollar standing still. In past crises it often rose, which
            softens the loss in reais
          </Trans>
        ) : (
          <Trans id="risk.shockDollarHint">
            Converting currencies alone would give {conversion}. The rest is how
            your holdings tended to react when the dollar fell
          </Trans>
        )}
      </p>
    </li>
  );
}

function ShockName({ id }: { id: RiskShockId }) {
  const { i18n } = useLingui();
  const moves = Object.values(
    RISK_SHOCKS.find((shock) => shock.id === id)?.moves ?? {},
  );
  const fall = plainPercent(String(moves[0] ?? 0), i18n.locale, 0);

  switch (id) {
    case "ibovespa":
      return <Trans id="risk.shockIbovespa">Ibovespa falls {fall}</Trans>;
    case "sp500":
      return <Trans id="risk.shockSp500">S&P 500 falls {fall}</Trans>;
    case "bothMarkets":
      return (
        <Trans id="risk.shockBoth">Both fall {fall} at the same time</Trans>
      );
    case "usdBrl":
      return (
        <Trans id="risk.shockDollar">
          Dollar falls {fall} against the real
        </Trans>
      );
  }
}
