import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { type AllocationRow, CASH_TICKER } from "@portifolio-tracker/shared";
import { Pause } from "lucide-react";
import { pauseReason } from "@/components/allocation/table/plan-reason";
import { AssetLink } from "@/components/asset-link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ContributionPlan } from "../../../../api/src/domain/contribution";
import { fillPercent } from "./order-list";

/**
 * Assets the plan would buy if they were not on hold, each with its reason
 * and a way to include it in this contribution. The choice is per cheque:
 * next month the question comes back.
 */
export function OnHoldCard({
  rows,
  included,
  onToggle,
}: {
  rows: AllocationRow[];
  included: ReadonlySet<string>;
  onToggle: (ticker: string) => void;
}) {
  const { i18n } = useLingui();

  if (rows.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Pause className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2>
            <Trans id="contribute.onHoldTitle">Waiting for your word</Trans>
          </h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          <Trans id="contribute.onHoldDescription">
            The plan wants more of these, but something asks for a second look
            first. A price that fell by half can recover or keep falling; only
            the case for owning it tells which.
          </Trans>
        </p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {rows.map((row) => {
            const isIncluded = included.has(row.ticker);

            return (
              <li
                key={row.ticker}
                className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-sm">
                    <AssetLink ticker={row.ticker} className="font-medium" />{" "}
                    {row.plan.fill === null ? null : (
                      <span className="ml-1 text-muted-foreground tabular-nums">
                        <Trans id="contribute.onHoldFill">
                          {fillPercent(row.plan.fill)} of the target
                        </Trans>
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {pauseReason(row.plan.pause, i18n)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={isIncluded ? "secondary" : "outline"}
                  aria-pressed={isIncluded}
                  onClick={() => onToggle(row.ticker)}
                >
                  {isIncluded ? (
                    <Trans id="contribute.included">Included</Trans>
                  ) : (
                    <Trans id="contribute.include">Include anyway</Trans>
                  )}
                </Button>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Where everything else stands, for whoever asks "why not this one?". */
export function LeftOut({ plan }: { plan: ContributionPlan }) {
  const by = (reason: ContributionPlan["skipped"][number]["reason"]) =>
    plan.skipped.filter((entry) => entry.reason === reason);
  const groups = [
    {
      id: "fuller",
      items: by("fuller"),
      label: (
        <Trans id="contribute.leftFuller">
          Closer to their target than the ones above
        </Trans>
      ),
    },
    {
      id: "class",
      items: by("class-limit"),
      label: (
        <Trans id="contribute.leftClass">
          The asset class has reached its budget
        </Trans>
      ),
    },
    {
      id: "unit",
      items: by("unit-too-large"),
      label: (
        <Trans id="contribute.leftUnit">
          The smallest tradable quantity exceeds the available budget
        </Trans>
      ),
    },
    {
      id: "limit",
      items: by("order-limit"),
      label: (
        <Trans id="contribute.leftLimit">
          Next in line: left out to keep the orders few and worth placing
        </Trans>
      ),
    },
    {
      id: "price",
      items: by("no-price"),
      label: <Trans id="contribute.leftPrice">Without a price today</Trans>,
    },
  ].filter((group) => group.items.length > 0);

  if (groups.length === 0) return null;

  return (
    <details className="group rounded-xl border bg-card px-6 py-4 text-sm">
      <summary className="cursor-pointer font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Trans id="contribute.leftTitle">Why not the others?</Trans>
      </summary>
      <dl className="mt-3 space-y-3">
        {groups.map((group) => (
          <div key={group.id}>
            <dt className="text-xs text-muted-foreground">{group.label}</dt>
            <dd className="mt-1 flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
              {[...group.items]
                .sort((a, b) => Number(a.fill ?? 0) - Number(b.fill ?? 0))
                .map((entry) => (
                  <span key={entry.ticker}>
                    {entry.ticker === CASH_TICKER ? (
                      <Trans id="assetClass.cash">Cash</Trans>
                    ) : (
                      <AssetLink ticker={entry.ticker} />
                    )}{" "}
                    {entry.fill === null ? null : (
                      <span className="text-muted-foreground">
                        {fillPercent(entry.fill)}
                      </span>
                    )}
                  </span>
                ))}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
