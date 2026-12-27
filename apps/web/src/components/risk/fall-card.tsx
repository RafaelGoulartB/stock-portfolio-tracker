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
import { formatTradeDate } from "@/lib/format";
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
  const measured = plainPercent(coverage, i18n.locale);
  const share =
    dominantWeek && plainPercent(dominantWeek.varianceShare, i18n.locale, 0);
  const week = dominantWeek && formatTradeDate(dominantWeek.weekEnd);

  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <CardTitle className="text-xl leading-snug text-balance">
          <h2>
            {fell ? (
              <Trans id="risk.fallTitle">
                In the last two years, today&apos;s mix would have fallen up to{" "}
                {percent}, about {money}
              </Trans>
            ) : (
              <Trans id="risk.neverFell">
                In the last two years, today&apos;s mix never closed a week
                below its previous high
              </Trans>
            )}
          </h2>
        </CardTitle>
        <CardDescription className="max-w-3xl">
          {fell ? <FallDates fall={maxDrawdown} /> : null}{" "}
          <Trans id="risk.fallHypothesis">
            The calculation uses what you hold now, in the same proportions, at
            past prices. It is not your real history.
          </Trans>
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
          {data.excluded.length > 0 ? (
            <div
              className={cn(
                Number(coverage) < RISK_LOW_COVERAGE &&
                  "text-sm font-medium text-foreground",
              )}
            >
              <p>
                <Trans id="risk.coverage">
                  Measured on {measured} of the portfolio. Every percentage and
                  amount here refers to that part. Left out:
                </Trans>
              </p>
              <ExcludedList excluded={data.excluded} />
            </div>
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
