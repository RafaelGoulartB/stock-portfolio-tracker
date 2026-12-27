import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type { RiskExclusion } from "@portifolio-tracker/shared";
import { AssetLink } from "@/components/asset-link";
import { formatTradeDate } from "@/lib/format";
import { plainPercent } from "./types";

/** Every holding without a full history, and why it has no number here. */
export function ExcludedList({ excluded }: { excluded: RiskExclusion[] }) {
  const { i18n } = useLingui();

  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-4">
      {excluded.map((entry) => (
        <li key={entry.ticker}>
          <AssetLink ticker={entry.ticker} className="font-medium">
            {entry.assetClass === "cash" ? (
              <Trans id="assetClass.cash">Cash</Trans>
            ) : (
              entry.ticker
            )}
          </AssetLink>
          {entry.weight === null
            ? null
            : ` (${plainPercent(entry.weight, i18n.locale)})`}
          {": "}
          <Reason entry={entry} />
        </li>
      ))}
    </ul>
  );
}

function Reason({ entry }: { entry: RiskExclusion }) {
  switch (entry.reason) {
    case "short_history": {
      const since = entry.since ? formatTradeDate(entry.since) : "";

      return (
        <Trans id="risk.excludedShort">
          has prices only since {since}, less than the two years needed
        </Trans>
      );
    }
    case "gaps":
      return <Trans id="risk.excludedGaps">has weeks without any price</Trans>;
    case "fx":
      return (
        <Trans id="risk.excludedFx">
          the USD/BRL history needed to convert it is unavailable
        </Trans>
      );
    case "no_price":
      return <Trans id="risk.excludedPrice">has no current price</Trans>;
    case "no_history":
      return (
        <Trans id="risk.excludedHistory">past prices are unavailable</Trans>
      );
  }
}
