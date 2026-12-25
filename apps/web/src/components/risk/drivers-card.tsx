import { plural, t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  CASH_TICKER,
  RISK_OUTSIZED_RATIO,
  type RiskShare,
} from "@portifolio-tracker/shared";
import { type ReactNode, useState } from "react";
import { AssetLink } from "@/components/asset-link";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { trpc } from "@/lib/api";
import { formatWeight } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type RiskMeasurement, times } from "./types";

type Grouping = "asset" | "category" | "currency";
type Row = RiskShare & { key: string; name: ReactNode };

const COLLAPSED_ROWS = 8;

/**
 * Share of the swings against share of the money, one bar per holding or
 * group. The mark is the money, so a bar past its mark weighs more in the
 * risk than in the portfolio without any color coding.
 */
export function DriversCard({ measurement }: { measurement: RiskMeasurement }) {
  const { i18n } = useLingui();
  const categories = trpc.categories.list.useQuery();
  const [grouping, setGrouping] = useState<Grouping>("asset");
  const [expanded, setExpanded] = useState(false);
  const cash = <Trans id="assetClass.cash">Cash</Trans>;
  const categoryNames = new Map(
    categories.data?.categories.map(({ id, name }) => [id, name]),
  );
  const groupName = (key: string): ReactNode =>
    key === "cash" ? (
      cash
    ) : key === "none" ? (
      <Trans id="overview.exposureNoCategory">No category</Trans>
    ) : grouping === "currency" ? (
      key === "USD" ? (
        <Trans id="risk.inDollars">In dollars</Trans>
      ) : (
        <Trans id="risk.inReais">In reais</Trans>
      )
    ) : (
      (categoryNames.get(key) ?? "…")
    );
  const rows: Row[] =
    grouping === "asset"
      ? measurement.assets.map((asset) => ({
          ...asset,
          key: asset.ticker,
          name:
            asset.ticker === CASH_TICKER ? (
              cash
            ) : (
              <AssetLink ticker={asset.ticker} />
            ),
        }))
      : (grouping === "category"
          ? measurement.byCategory
          : measurement.byCurrency
        ).map((group) => ({ ...group, name: groupName(group.key) }));
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  const scale = Math.max(
    0.01,
    ...rows.flatMap((row) => [Number(row.weight), Number(row.riskShare ?? 0)]),
  );
  const half = measurement.halfOfRiskIn;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="leading-snug">
          <h2>
            {half === null ? (
              <Trans id="risk.driversTitle">What drives the swings</Trans>
            ) : (
              i18n._(
                t({
                  id: "risk.driversHalf",
                  message: plural(
                    { half },
                    {
                      one: "# holding makes half of the swings",
                      other: "# holdings make half of the swings",
                    },
                  ),
                }),
              )
            )}
          </h2>
        </CardTitle>
        <CardDescription>
          <Trans id="risk.driversDescription">
            The bar is the share of the swings; the mark is the share of the
            money. Past the mark, it weighs more in the risk than in the
            portfolio.
          </Trans>
        </CardDescription>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          className="mt-1"
          value={grouping}
          onValueChange={(value) => {
            if (value) setGrouping(value as Grouping);
          }}
          aria-label={i18n._(
            t({ id: "overview.exposureGroupBy", message: "Group by" }),
          )}
        >
          <ToggleGroupItem value="asset" className="flex-none px-3">
            <Trans id="risk.byAsset">Holding</Trans>
          </ToggleGroupItem>
          <ToggleGroupItem value="category" className="flex-none px-3">
            <Trans id="overview.exposureByCategory">Category</Trans>
          </ToggleGroupItem>
          <ToggleGroupItem value="currency" className="flex-none px-3">
            <Trans id="overview.exposureByCurrency">Currency</Trans>
          </ToggleGroupItem>
        </ToggleGroup>
      </CardHeader>
      <CardContent className="flex-1 space-y-4">
        <ul className="space-y-4">
          {shown.map((row) => (
            <DriverRow key={row.key} row={row} scale={scale} />
          ))}
        </ul>
        {rows.length > COLLAPSED_ROWS ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? (
              <Trans id="risk.showFewer">Show fewer</Trans>
            ) : (
              <Trans id="risk.showAll">Show all {rows.length}</Trans>
            )}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function DriverRow({ row, scale }: { row: Row; scale: number }) {
  const { i18n } = useLingui();
  const weight = Number(row.weight);
  const share = row.riskShare === null ? null : Number(row.riskShare);
  // A share that prints as zero is zero, never "-0.0%".
  const risk = share !== null && Math.abs(share) < 0.0005 ? 0 : share;
  const ratio = risk !== null && weight > 0 ? risk / weight : 0;
  const outsized = ratio >= RISK_OUTSIZED_RATIO;
  const width = (value: number) => `${(Math.max(0, value) / scale) * 100}%`;
  const softened = risk !== null && risk < 0;

  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate font-medium">{row.name}</span>
        <span className="shrink-0 tabular-nums">
          {risk === null ? "–" : formatWeight(String(risk))}{" "}
          <span className="text-muted-foreground">
            <Trans id="risk.ofMoney">
              with {formatWeight(row.weight)} of the money
            </Trans>
          </span>
        </span>
      </div>
      <div className="relative mt-1.5 h-2" aria-hidden="true">
        <div className="h-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-r-full",
              outsized ? "bg-chart-primary" : "bg-chart-primary/50",
            )}
            style={{ width: width(risk ?? 0) }}
          />
        </div>
        <span
          className="absolute -top-0.5 h-3 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card"
          style={{ left: width(weight) }}
        />
      </div>
      {outsized ? (
        <p className="mt-1 text-xs text-muted-foreground">
          <Trans id="risk.outsized">
            Weighs {times(ratio, i18n.locale)} as much in the swings as in the
            money
          </Trans>
        </p>
      ) : softened ? (
        <p className="mt-1 text-xs text-muted-foreground">
          <Trans id="risk.softened">
            Tended to rise when the rest fell, so it softened the swings
          </Trans>
        </p>
      ) : null}
    </li>
  );
}
