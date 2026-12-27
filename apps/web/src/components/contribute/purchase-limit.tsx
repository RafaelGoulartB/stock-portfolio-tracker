import { Trans } from "@lingui/react/macro";
import { CASH_TICKER, type Currency } from "@portifolio-tracker/shared";
import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { formatMoney, formatWeightPrecise } from "@/lib/format";
import type { ContributionPlan } from "../../../../api/src/domain/contribution";

export function purchaseCount(plan: ContributionPlan) {
  return plan.orders.filter((order) => order.ticker !== CASH_TICKER).length;
}

export function PurchaseLimit({
  flexible,
  limited,
  currency,
  limit,
  checked,
  onChange,
}: {
  flexible: ContributionPlan;
  limited: ContributionPlan;
  currency: Currency;
  limit: number;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const id = useId();
  const columns = [flexible, limited];
  const rows = [
    {
      id: "count",
      label: <Trans id="limit.purchases">Purchases</Trans>,
      value: (plan: ContributionPlan) => purchaseCount(plan),
    },
    {
      id: "cash",
      label: <Trans id="limit.cash">Added to cash</Trans>,
      value: (plan: ContributionPlan) => formatMoney(plan.cashTotal, currency),
    },
    ...(columns.some((plan) => Number(plan.cashUsed) > 0)
      ? [
          {
            id: "used",
            label: <Trans id="limit.reused">Taken from cash</Trans>,
            value: (plan: ContributionPlan) =>
              formatMoney(plan.cashUsed, currency),
          },
        ]
      : []),
    ...(columns.some((plan) => Number(plan.fxCost) > 0)
      ? [
          {
            id: "fees",
            label: <Trans id="limit.fees">FX cost</Trans>,
            value: (plan: ContributionPlan) =>
              formatMoney(plan.fxCost, currency),
          },
        ]
      : []),
    {
      id: "drift",
      label: <Trans id="contribute.drift">Distance from targets</Trans>,
      value: (plan: ContributionPlan) =>
        plan.distanceAfter !== null
          ? formatWeightPrecise(plan.distanceAfter)
          : "—",
    },
  ];
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={(next) => onChange(next === true)}
        />
        <Label htmlFor={id} className="leading-snug">
          <Trans id="limit.choose">Cap purchases at {limit} this time</Trans>
        </Label>
      </div>
      {purchaseCount(flexible) > limit ? (
        <table className="w-full table-fixed text-right text-xs tabular-nums sm:text-sm [&_td]:py-1 [&_td]:break-words">
          <caption className="sr-only">
            <Trans id="limit.caption">Compare the two purchase lists</Trans>
          </caption>
          <thead>
            <tr>
              <td className="w-[36%]" />
              <th
                scope="col"
                className={
                  checked
                    ? "font-normal text-muted-foreground"
                    : "font-semibold"
                }
              >
                <Trans id="limit.prefer">Flexible</Trans>
              </th>
              <th
                scope="col"
                className={
                  checked
                    ? "font-semibold"
                    : "font-normal text-muted-foreground"
                }
              >
                <Trans id="limit.cap">Limited</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th
                  scope="row"
                  className="text-left font-normal text-muted-foreground"
                >
                  {row.label}
                </th>
                <td
                  className={checked ? "text-muted-foreground" : "font-medium"}
                >
                  {row.value(flexible)}
                </td>
                <td
                  className={checked ? "font-medium" : "text-muted-foreground"}
                >
                  {row.value(limited)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">
        <Trans id="limit.why">
          The flexible plan can open more purchases to stay within targets. A
          hard limit leaves the rest in cash, which does not count as a
          purchase.
        </Trans>
      </p>
    </div>
  );
}
