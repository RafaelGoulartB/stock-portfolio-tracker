import { Trans } from "@lingui/react/macro";
import type { Currency } from "@portifolio-tracker/shared";
import { AssetClassLabel } from "@/components/asset-labels";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatSignedMoney, formatWeight } from "@/lib/format";
import type { ContributionPlan } from "../../../../api/src/domain/contribution";

export function PlanMix({
  plan,
  currency,
}: {
  plan: ContributionPlan;
  currency: Currency;
}) {
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle>
          <h2>
            <Trans id="contribute.mix">
              Allocation after this contribution
            </Trans>
          </h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          <Trans id="contribute.mixHint">
            Each purchase must fit both the asset target and the combined
            targets of its class. The marker shows the class target.
          </Trans>
        </p>
      </CardHeader>
      <CardContent>
        <table className="w-full text-right text-xs tabular-nums sm:text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="pb-1 text-left font-normal">
                <Trans id="contribute.class">Class</Trans>
              </th>
              <th scope="col" className="pb-1 font-normal">
                <Trans id="targets.colToday">Today</Trans>
              </th>
              <th scope="col" className="pb-1 font-normal">
                <Trans id="contribute.after">After</Trans>
              </th>
              <th scope="col" className="pb-1 font-normal">
                <Trans id="targets.colTarget">Target</Trans>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {plan.mix.map(({ assetClass, before, after, target, amount }) => (
              <tr key={assetClass}>
                <th
                  scope="row"
                  className="max-w-32 py-2 pr-1 text-left font-medium sm:w-1/2"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 sm:pr-6">
                    <AssetClassLabel assetClass={assetClass} />
                    {Number(amount) !== 0 ? (
                      <span className="break-all text-xs font-normal text-muted-foreground">
                        {formatSignedMoney(amount, currency)}
                      </span>
                    ) : null}
                  </div>
                  <div
                    className="relative mt-1.5 h-1.5 rounded-full bg-muted sm:mr-6"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full bg-primary/55"
                      style={{ width: `${Number(after) * 100}%` }}
                    />
                    <span
                      className="absolute -top-0.5 h-2.5 w-0.5 -translate-x-1/2 rounded bg-foreground"
                      style={{ left: `${Number(target) * 100}%` }}
                    />
                  </div>
                </th>
                <td className="pl-1 text-muted-foreground">
                  {before === null ? "—" : formatWeight(before)}
                </td>
                <td className="pl-1 font-medium">{formatWeight(after)}</td>
                <td className="pl-1 text-muted-foreground">
                  {formatWeight(target)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">
          <Trans id="contribute.mixLimit">
            At current prices, with any remainder in cash. Funds can overlap
            with other holdings.
          </Trans>
        </p>
      </CardContent>
    </Card>
  );
}
