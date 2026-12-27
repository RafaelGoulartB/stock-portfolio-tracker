import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { Stat, StatStrip } from "@/components/analysis/primitives";
import {
  type CurrencyCode,
  formatSignedPercent,
  formatTradeDate,
} from "@/lib/format";
import { plainPercent, type RiskMeasurement, roundMoney, times } from "./types";

/** Short falls, and the size of the ordinary swings against the market's. */
export function SwingStrip({
  measurement,
  currency,
}: {
  measurement: RiskMeasurement;
  currency: CurrencyCode;
}) {
  const { i18n } = useLingui();
  const { worstWeek, worstMonth, ibovespa } = measurement;
  const swing = plainPercent(measurement.volatility, i18n.locale, 0);
  const indexSwing =
    ibovespa && plainPercent(ibovespa.volatility, i18n.locale, 0);
  const indexFall = ibovespa && plainPercent(ibovespa.maxDrawdown, i18n.locale);

  return (
    <StatStrip className="sm:grid-cols-2 lg:grid-cols-4">
      <Stat
        label={<Trans id="risk.worstWeek">Worst week</Trans>}
        value={formatSignedPercent(worstWeek.percent)}
        hint={<Period move={worstWeek} currency={currency} />}
      />
      <Stat
        label={<Trans id="risk.worstMonth">Worst four weeks in a row</Trans>}
        value={formatSignedPercent(worstMonth.percent)}
        hint={<Period move={worstMonth} currency={currency} />}
      />
      <Stat
        label={<Trans id="risk.swings">Size of the swings in a year</Trans>}
        value={swing}
        hint={
          <Trans id="risk.swingsHint">
            In most years the result stays within this distance of the average,
            up or down
          </Trans>
        }
      />
      <Stat
        label={
          <Trans id="risk.againstIbovespa">Compared with the Ibovespa</Trans>
        }
        value={
          ibovespa?.ratio ? (
            <Trans id="risk.ratio">
              Moves {times(Number(ibovespa.ratio), i18n.locale)} as much
            </Trans>
          ) : (
            <span className="text-sm font-normal text-muted-foreground">
              <Trans id="overview.unavailable">Unavailable</Trans>
            </span>
          )
        }
        hint={
          ibovespa ? (
            <Trans id="risk.ratioHint">
              The index swung {indexSwing} a year and fell up to {indexFall}
            </Trans>
          ) : null
        }
      />
    </StatStrip>
  );
}

function Period({
  move,
  currency,
}: {
  move: RiskMeasurement["worstWeek"];
  currency: CurrencyCode;
}) {
  const { i18n } = useLingui();
  const money = roundMoney(move.money, currency, i18n.locale);
  const day = formatTradeDate(move.weekEnd);

  return Number(move.percent) < 0 ? (
    <Trans id="risk.periodLoss">
      About {money} less. Ended on {day}
    </Trans>
  ) : (
    <Trans id="risk.periodEnd">Ended on {day}</Trans>
  );
}
