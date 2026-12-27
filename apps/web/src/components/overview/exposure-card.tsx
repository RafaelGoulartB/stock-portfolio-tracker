import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  type AllocationRow,
  type AssetClass,
  CASH_TICKER,
} from "@portifolio-tracker/shared";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { assetClassText } from "@/components/asset-labels";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { trpc } from "@/lib/api";
import { formatWeight, formatWeightPoints } from "@/lib/format";
import { groupExposure } from "../../../../api/src/domain/exposure";

type Grouping = "class" | "category" | "currency";

const CASH_GROUP = "cash";
const NO_CATEGORY = "none";

/**
 * Where the money is against where the plan wants it, one bar per group.
 * The bar is today's weight and the mark is the target, so a bar short of
 * its mark reads as "still to buy" without any color coding.
 */
export function ExposureCard({ rows }: { rows: AllocationRow[] }) {
  const { i18n } = useLingui();
  const [grouping, setGrouping] = useState<Grouping>("class");
  const categories = trpc.categories.list.useQuery(undefined, {
    enabled: grouping === "category",
  });

  const categoryByTicker = useMemo(
    () =>
      new Map(
        categories.data?.assets.map((asset) => [
          asset.ticker,
          asset.categoryId,
        ]),
      ),
    [categories.data],
  );
  const groups = useMemo(
    () =>
      groupExposure(rows, (row) =>
        grouping === "class"
          ? row.assetClass
          : row.ticker === CASH_TICKER
            ? CASH_GROUP
            : grouping === "currency"
              ? row.currency
              : (categoryByTicker.get(row.ticker) ?? NO_CATEGORY),
      ),
    [rows, grouping, categoryByTicker],
  );
  const nameByCategory = new Map(
    categories.data?.categories.map((category) => [category.id, category.name]),
  );
  const label = (key: string) =>
    grouping === "class"
      ? assetClassText(key as AssetClass, i18n)
      : key === CASH_GROUP
        ? i18n._(t({ id: "assetClass.cash", message: "Cash" }))
        : key === NO_CATEGORY
          ? i18n._(
              t({ id: "overview.exposureNoCategory", message: "No category" }),
            )
          : (nameByCategory.get(key) ?? key);
  const scale = Math.max(
    0.01,
    ...groups.flatMap((group) => [Number(group.current), Number(group.target)]),
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            <Trans id="overview.exposureTitle">Plan and reality</Trans>
          </h2>
        </CardTitle>
        <CardDescription>
          <Trans id="overview.exposureDescriptionV5">
            How the portfolio is divided. The mark is your target.
          </Trans>
        </CardDescription>
        <div className="mt-2">
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={grouping}
            onValueChange={(value) => {
              if (value) setGrouping(value as Grouping);
            }}
            aria-label={i18n._(
              t({ id: "overview.exposureGroupBy", message: "Group by" }),
            )}
          >
            <ToggleGroupItem value="class" className="flex-none px-2.5">
              <Trans id="contribute.class">Class</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem value="category" className="flex-none px-2.5">
              <Trans id="overview.exposureByCategory">Category</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem value="currency" className="flex-none px-2.5">
              <Trans id="overview.exposureByCurrency">Currency</Trans>
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </CardHeader>
      <CardContent className="flex-1">
        {grouping === "category" && !categories.data ? (
          <p className="text-sm text-muted-foreground">
            {categories.isError ? (
              <Trans id="overview.unavailable">Unavailable</Trans>
            ) : (
              <Trans id="overview.loadingCategories">Loading categories…</Trans>
            )}
          </p>
        ) : (
          <ul className="space-y-4">
            {groups.map((group) => {
              const name = label(group.key);
              const points = formatWeightPoints(group.gap);

              return (
                <li key={group.key}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium">{name}</span>
                    <span className="shrink-0 tabular-nums">
                      {formatWeight(group.current)}{" "}
                      <span className="text-muted-foreground">
                        <Trans id="overview.exposureOfTarget">
                          of {formatWeight(group.target)}
                        </Trans>
                      </span>
                    </span>
                  </div>
                  <div className="relative mt-1.5 h-2" aria-hidden="true">
                    <div className="h-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary/70"
                        style={{
                          width: `${(Number(group.current) / scale) * 100}%`,
                        }}
                      />
                    </div>
                    <span
                      className="absolute -top-0.5 h-3 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
                      style={{
                        left: `${(Number(group.target) / scale) * 100}%`,
                      }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                    {points === formatWeightPoints("0") ? (
                      <Trans id="overview.exposureOnTarget">on target</Trans>
                    ) : group.gap.startsWith("-") ? (
                      <Trans id="overview.exposureAbove">
                        {points} p.p. above the target
                      </Trans>
                    ) : (
                      <Trans id="overview.exposureBelow">
                        {points} p.p. below the target
                      </Trans>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
      <CardFooter>
        <Link
          to="/allocation"
          className="text-sm font-medium underline-offset-4 hover:underline"
        >
          <Trans id="overview.exposureLink">See every asset</Trans>
        </Link>
      </CardFooter>
    </Card>
  );
}
