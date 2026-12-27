import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type { PlanPosition } from "@portifolio-tracker/shared";
import { Pause } from "lucide-react";
import { formatPercentAxis } from "@/lib/format";
import { cn } from "@/lib/utils";
import { pauseReason } from "./plan-reason";

/**
 * How full an asset is against its target. The bar ends at the target, so a
 * short bar is money still to come; past it the bar stays full and the number
 * says by how much.
 */
export function FillCell({ plan }: { plan: PlanPosition }) {
  const { i18n } = useLingui();

  if (plan.fill === null) {
    return <span className="text-muted-foreground">—</span>;
  }

  const fill = Number(plan.fill);

  return (
    <span className="flex items-center justify-end gap-1.5">
      {plan.pause ? (
        <span title={pauseReason(plan.pause, i18n) ?? undefined}>
          <Pause className="size-3.5 text-caution" aria-hidden="true" />
          <span className="sr-only">
            <Trans id="allocation.pausedBadge">on hold</Trans>
          </span>
        </span>
      ) : null}
      <span
        className="h-1.5 w-10 shrink-0 overflow-hidden rounded-full bg-muted"
        aria-hidden="true"
      >
        <span
          className={cn(
            "block h-full rounded-full",
            plan.status === "oversized" ? "bg-caution" : "bg-primary/70",
          )}
          style={{ width: `${Math.min(100, fill * 100)}%` }}
        />
      </span>
      <span
        className={cn(
          "w-11 text-right",
          plan.status === "below" ? "font-medium" : "text-muted-foreground",
        )}
      >
        {formatPercentAxis(Math.round(fill * 100) / 100)}
      </span>
    </span>
  );
}
