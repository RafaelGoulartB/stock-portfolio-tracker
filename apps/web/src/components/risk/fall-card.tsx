import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { RISK_LOW_COVERAGE } from "@portifolio-tracker/shared";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatMoney, formatTradeDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ExcludedList } from "./excluded-list";
import { FallChart } from "./fall-chart";
import {
  plainPercent,
  type RiskData,
  type RiskMeasurement,
  roundMoney,
} from "./types";

/** The answer first: the deepest fall today's mix would have gone through. */
export function FallCard({
  data,
  measurement,
}: {
  data: RiskData;
  measurement: RiskMeasurement;
}) {
  const { i18n } = useLingui();
  const { maxDrawdown, dominantWeek, coverage } = measurement;
  const fell = Number(maxDrawdown.percent) < 0;
  const percent = plainPercent(maxDrawdown.percent, i18n.locale);
  const money = roundMoney(
    maxDrawdown.money,
    data.displayCurrency,
    i18n.locale,
  );
  const coveredValue = formatMoney(
    measurement.measuredValue,
    data.displayCurrency,
  );
  const measured =
    coverage === null ? null : plainPercent(coverage, i18n.locale);
  const partial = data.excluded.length > 0;
  const share =
    dominantWeek && plainPercent(dominantWeek.varianceShare, i18n.locale, 0);
  const week = dominantWeek && formatTradeDate(dominantWeek.weekEnd);

  return (
    <Card>
      <CardHeader className="space-y-1.5">
        {partial && (
          <p
            className={cn(
              "text-sm font-medium",
              (coverage === null || Number(coverage) < RISK_LOW_COVERAGE) &&
                "text-caution",
            )}
          >
            {measured === null ? (
              <Trans id="risk.unknownCoverage">
                Only {coveredValue} measured. At least one current price is
                missing, so the share of the full portfolio is unknown.
              </Trans>
            ) : measured === plainPercent("1", i18n.locale) ? (
              <Trans id="risk.roundedCoverage">
                Partial history. Only the measured {coveredValue} is included
                below.
              </Trans>
            ) : (
              <Trans id="risk.partialCoverage">
                Measured {coveredValue} · {measured} of your portfolio. All
                figures below refer to this part.
              </Trans>
            )}
          </p>
        )}
        <CardTitle className="text-xl leading-snug text-balance">
          <h2>
            {fell ? (
              <Trans id="risk.measuredFall">
                The largest simulated drop over two years was {percent}, about{" "}
                {money}
              </Trans>
            ) : (
              <Trans id="risk.measuredFlat">
                In this simulation the measured holdings never closed a week
                below their previous high
              </Trans>
            )}
          </h2>
        </CardTitle>
        <CardDescription className="max-w-3xl">
          {fell ? <FallDates fall={maxDrawdown} /> : null}{" "}
          <Trans id="risk.simulation">
            This simulation applies today’s weights to historical prices each
            week. It excludes the actual timing of your trades.
          </Trans>
          {partial && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer rounded-sm font-medium text-foreground focus-visible:outline-2">
                <Trans id="risk.omitted">
                  Excluded holdings ({data.excluded.length})
                </Trans>
              </summary>
              <ExcludedList excluded={data.excluded} />
            </details>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <FallChart measurement={measurement} />
        <div className="max-w-3xl space-y-2 text-xs text-muted-foreground">
          <p>
            <Trans id="risk.twoYearsLimit">
              Two years hold few crises. Bigger falls are possible.
            </Trans>{" "}
            {dominantWeek ? (
              <Trans id="risk.dominantWeek">
                A single week, the one ending on {week}, accounts for {share} of
                all the swings measured on this page.
              </Trans>
            ) : null}
          </p>
          {data.flatFx ? (
            <p className="font-medium text-foreground">
              <Trans id="risk.flatFx">
                Your manual USD/BRL rate is the same for every day, so the
                swings of the dollar are not counted here.
              </Trans>
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function FallDates({ fall }: { fall: RiskMeasurement["maxDrawdown"] }) {
  const peak = formatTradeDate(fall.peak);
  const trough = formatTradeDate(fall.trough);

  if (fall.recovered === null) {
    return (
      <Trans id="risk.fallOpen">
        The fall went from {peak} to {trough} and has not been recovered yet.
      </Trans>
    );
  }

  const recovered = formatTradeDate(fall.recovered);

  return (
    <Trans id="risk.fallRecovered">
      The fall went from {peak} to {trough} and was recovered by {recovered}.
    </Trans>
  );
}
