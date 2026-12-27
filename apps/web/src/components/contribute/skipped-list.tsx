import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { type AllocationRow, CASH_TICKER } from "@portifolio-tracker/shared";
import { Pause } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { pauseReason } from "@/components/allocation/table/plan-reason";
import { AssetLink } from "@/components/asset-link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney, formatWeightPrecise } from "@/lib/format";
import type { ContributionPlan } from "../../../../api/src/domain/contribution";
import { fillPercent } from "./order-list";
import {
  type AllocationData,
  buildContributionPlan,
  type PauseReview,
  type PlanOptions,
  pauseKey,
} from "./use-contribution-plan";

type ReviewProps = {
  data: AllocationData;
  options: PlanOptions;
  onReview: (row: AllocationRow, note: string | null) => void;
};

/** Preview a single change against this contribution, with every other limit intact. */
function ExceptionDialog({
  row,
  data,
  options,
  onReview,
}: ReviewProps & { row: AllocationRow }) {
  const { i18n } = useLingui();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const id = useId();
  const included = options.included.has(row.ticker);
  const order = useMemo(
    () =>
      open && Number(options.amount) > 0
        ? buildContributionPlan(data, {
            ...options,
            included: new Set([...options.included, row.ticker]),
          }).orders.find((order) => order.ticker === row.ticker)
        : undefined,
    [data, open, options, row.ticker],
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next && included) {
          onReview(row, null);
          return;
        }
        setOpen(next);
        if (!next) setReason("");
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-haspopup={included ? false : "dialog"}
        >
          {included ? (
            <Trans id="contribute.restorePause">Restore pause</Trans>
          ) : (
            <Trans id="contribute.reviewPause">Review pause</Trans>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <Trans id="contribute.pauseTitle">
              Why add to {row.ticker} now?
            </Trans>
          </DialogTitle>
          <DialogDescription>
            {pauseReason(row.plan.pause, i18n)}
          </DialogDescription>
        </DialogHeader>
        {order ? (
          <>
            <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-sm tabular-nums">
              <p className="font-medium">
                <Trans id="contribute.exceptionAmount">
                  Possible order of{" "}
                  {formatMoney(order.amount, data.summary.displayCurrency)}
                </Trans>
              </p>
              <p className="text-muted-foreground">
                <Trans id="contribute.exceptionImpactV6">
                  With new money still unassigned, {row.ticker} covers{" "}
                  {fillPercent(order.fillAtDeposit)} of its{" "}
                  {formatWeightPrecise(order.target)} target. After the plan it
                  covers {fillPercent(order.fillAfter)}.
                </Trans>
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor={id}>
                <Trans id="contribute.pauseEvidence">
                  What changed, and what evidence argues against buying?
                </Trans>
              </Label>
              <Textarea
                id={id}
                value={reason}
                maxLength={200}
                required
                rows={3}
                className="max-h-40"
                aria-describedby={`${id}-help`}
                onChange={(event) => setReason(event.target.value)}
              />
              <p id={`${id}-help`} className="text-xs text-muted-foreground">
                <Trans id="contribute.pauseNoteHelp">
                  For this plan only. Your reason stays in the checklist and is
                  saved with the purchase if you record it here.
                </Trans>
              </p>
            </div>
          </>
        ) : (
          <p className="text-sm">
            {Number(options.amount) > 0 ? (
              <Trans id="contribute.pauseNoOrder">
                With the other limits in place, lifting this pause would not
                create an order.
              </Trans>
            ) : (
              <Trans id="contribute.pauseNeedsAmount">
                Enter a contribution amount to see what would change first.
              </Trans>
            )}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              <Trans id="contribute.keepPause">Keep on hold</Trans>
            </Button>
          </DialogClose>
          {order ? (
            <DialogClose asChild>
              <Button
                type="button"
                disabled={!reason.trim()}
                onClick={() => onReview(row, reason.trim())}
              >
                <Trans id="contribute.allowOnce">Allow this time</Trans>
              </Button>
            </DialogClose>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function OnHoldCard({
  rows,
  reviews,
  ...props
}: ReviewProps & {
  rows: AllocationRow[];
  reviews: ReadonlyMap<string, PauseReview>;
}) {
  const { i18n } = useLingui();

  if (rows.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Pause className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2>
            <Trans id="contribute.pausedTitle">On hold</Trans>
          </h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          <Trans id="contribute.pausedDescription">
            You can leave these out and continue. An exception applies only to
            this contribution and respects the asset and class limits.
          </Trans>
        </p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {rows.map((row) => {
            const isIncluded = props.options.included.has(row.ticker);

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
                <ExceptionDialog key={pauseKey(row)} row={row} {...props} />
                {isIncluded ? (
                  <p className="w-full rounded-lg bg-muted/50 p-2 text-xs wrap-anywhere">
                    {reviews.get(row.ticker)?.note}
                  </p>
                ) : null}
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
