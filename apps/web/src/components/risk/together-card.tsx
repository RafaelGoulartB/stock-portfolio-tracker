import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { AssetLink } from "@/components/asset-link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatWeight } from "@/lib/format";
import { plainPercent, type RiskMeasurement } from "./types";

/** Holdings that behaved like one position, whatever their names say. */
export function TogetherCard({
  measurement,
}: {
  measurement: RiskMeasurement;
}) {
  const { i18n } = useLingui();
  const { together, typicalSameDirection } = measurement;
  const typical =
    typicalSameDirection && plainPercent(typicalSameDirection, i18n.locale, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="leading-snug">
          <h2>
            <Trans id="risk.togetherTitle">Holdings that move together</Trans>
          </h2>
        </CardTitle>
        <CardDescription>
          <Trans id="risk.togetherDescription">
            Different names that rose and fell in the same weeks. In a bad week,
            each group tends to act like one larger holding.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {together.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <Trans id="risk.togetherNone">
              No group of holdings moved together strongly enough to stand out.
            </Trans>
          </p>
        ) : (
          <>
            <ul className="divide-y">
              {together.map((group) => {
                const weight = formatWeight(group.weight);
                const risk = group.riskShare && formatWeight(group.riskShare);
                const same = plainPercent(group.sameDirection, i18n.locale, 0);

                return (
                  <li
                    key={group.tickers.join()}
                    className="space-y-1.5 py-4 first:pt-0"
                  >
                    <p className="flex flex-wrap gap-1.5">
                      {group.tickers.map((ticker) => (
                        <AssetLink
                          key={ticker}
                          ticker={ticker}
                          className="rounded-md border bg-muted/40 px-2 py-0.5 text-sm font-medium"
                        />
                      ))}
                    </p>
                    <p className="text-sm tabular-nums">
                      <Trans id="risk.togetherShare">
                        {weight} of the money and {risk} of the swings
                      </Trans>
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      <Trans id="risk.togetherWeeks">
                        Moved the same way in {same} of the weeks
                      </Trans>
                    </p>
                  </li>
                );
              })}
            </ul>
            {typical ? (
              <p className="border-t pt-4 text-xs text-muted-foreground">
                <Trans id="risk.togetherTypical">
                  For comparison, two of your holdings typically move the same
                  way in {typical} of the weeks.
                </Trans>
              </p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
