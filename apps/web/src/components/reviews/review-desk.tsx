import { Trans } from "@lingui/react/macro";
import { useBlocker } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { gradeToneClass } from "@/components/allocation/quarter-review-cell";
import {
  ReviewEditorForm,
  type ReviewSaveInput,
} from "@/components/allocation/review-editor-form";
import { AssetLink } from "@/components/asset-link";
import { AssetLogo } from "@/components/asset-logo";
import { ExternalAssetLinksMenu } from "@/components/external-asset-links-menu";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatMoney,
  formatSignedPercent,
  formatWeight,
  pnlClassName,
} from "@/lib/format";
import { formatDecimalInput } from "@/lib/numeric-input";
import { formatQuarterTitle, shiftQuarter, toQuarter } from "@/lib/quarters";
import { cn } from "@/lib/utils";
import type { selectReview } from "./queue";
import { ReviewDate } from "./review-date";

/** Earlier quarters shown next to the form. */
const HISTORY = 4;

function Fact({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium tabular-nums">
        {children}
      </dd>
    </div>
  );
}

/** Everything needed to grade one company's quarter without leaving it. */
export function ReviewDesk({
  item,
  onPeriodChange,
  saving,
  onSave,
  onRemove,
  onSkip,
}: {
  item: NonNullable<ReturnType<typeof selectReview>>;
  onPeriodChange: (period: string) => void;
  saving: boolean;
  onSave: (input: ReviewSaveInput) => void;
  onRemove: (input: { ticker: string; period: string }) => void;
  onSkip?: () => void;
}) {
  const { row, cycle, period, periods } = item;
  const [dirty, setDirty] = useState(false);
  const blocker = useBlocker({
    disabled: !dirty,
    withResolver: true,
    enableBeforeUnload: dirty,
    shouldBlockFn: ({ next }) =>
      next.fullPath !== "/reviews" ||
      next.search.ticker !== row.ticker ||
      (next.search.period ?? cycle.period ?? periods[0]) !== period,
  });
  const current = row.reviews.find((review) => review.period === period);
  const history = row.reviews
    .filter((review) => review.period < period)
    .sort((a, b) => b.period.localeCompare(a.period))
    .slice(0, HISTORY);
  const reminder = history.find(
    (review) =>
      review.period === shiftQuarter(toQuarter(period), -1).key &&
      review.watchNext,
  );

  return (
    <Card>
      <Dialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <Trans id="reviews.unsavedTitle">
                Discard your edits to {row.ticker}?
              </Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans id="reviews.unsavedText">
                You have unsaved changes for{" "}
                {formatQuarterTitle(toQuarter(period))}. Leaving now will
                discard them.
              </Trans>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={blocker.reset}>
              <Trans id="reviews.keepEditing">Keep editing</Trans>
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={blocker.proceed}
            >
              <Trans id="reviews.discard">Discard changes</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CardHeader className="px-3 sm:px-6">
        <CardTitle className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <AssetLogo
            ticker={row.ticker}
            assetClass={row.assetClass}
            currency={row.currency}
          />
          <h2 className="text-base sm:text-lg">
            <AssetLink ticker={row.ticker}>{row.ticker}</AssetLink>
          </h2>
          <ExternalAssetLinksMenu
            ticker={row.ticker}
            assetClass={row.assetClass}
            currency={row.currency}
          />
        </CardTitle>
        <CardDescription className="col-span-full">
          <Trans id="reviews.verifyQuarter">
            Check the published report and confirm the quarter. The calendar can
            be an estimate.
          </Trans>
        </CardDescription>
        {onSkip ? (
          <CardAction className="row-span-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-sm:px-1.5 max-sm:text-xs"
              disabled={saving}
              onClick={onSkip}
            >
              <Trans id="reviews.skip">Skip for now</Trans>
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4 px-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="reviews-quarter">
            <Trans id="reviews.quarter">Review quarter</Trans>
          </Label>
          <Select
            value={period}
            disabled={saving}
            onValueChange={onPeriodChange}
          >
            <SelectTrigger id="reviews-quarter" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {periods.map((entry) => (
                <SelectItem key={entry} value={entry}>
                  {formatQuarterTitle(toQuarter(entry))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {period !== cycle.period ? (
            <span className="text-xs text-muted-foreground">
              <Trans id="reviews.manualQuarter">Manual review</Trans>
            </span>
          ) : null}
        </div>
        <div className="space-y-3 rounded-lg border bg-muted/30 px-3 py-3">
          <dl className="grid grid-cols-2 gap-3">
            {row.hasPosition ? (
              <Fact
                label={<Trans id="reviews.factWeight">Weight and target</Trans>}
              >
                {row.plan.weight === null ? "—" : formatWeight(row.plan.weight)}{" "}
                {row.targetWeight === null ? null : (
                  <span className="font-normal text-muted-foreground">
                    <Trans id="overview.exposureOfTarget">
                      of {formatWeight(row.targetWeight)}
                    </Trans>
                  </span>
                )}
              </Fact>
            ) : (
              <Fact label={<Trans id="reviews.factPosition">Position</Trans>}>
                <Trans id="reviews.watch">Watch only</Trans>
                {row.targetWeight === null ? null : (
                  <span className="ml-2 font-normal text-muted-foreground">
                    <Trans id="reviews.watchTarget">
                      Target {formatWeight(row.targetWeight)}
                    </Trans>
                  </span>
                )}
              </Fact>
            )}
            <Fact label={<Trans id="reviews.factNext">Next results</Trans>}>
              {cycle.nextResultDate ? (
                <ReviewDate cycle={cycle} />
              ) : (
                <Trans id="reviews.noDate">No date available</Trans>
              )}
            </Fact>
          </dl>
          <details className="text-xs text-muted-foreground">
            <summary className="w-fit cursor-pointer rounded-sm font-medium focus-visible:outline-ring">
              {row.hasPosition ? (
                <Trans id="reviews.marketContext">
                  See price and open result
                </Trans>
              ) : (
                <Trans id="reviews.watchPrice">See current price</Trans>
              )}
            </summary>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-foreground">
              <Fact label={<Trans id="reviews.factPrice">Price now</Trans>}>
                {row.marketPrice === null
                  ? "—"
                  : formatMoney(row.marketPrice, row.currency)}
              </Fact>
              {row.hasPosition ? (
                <Fact
                  label={<Trans id="reviews.factResult">Open result</Trans>}
                >
                  {row.unrealizedPnlPercent === null ? (
                    "—"
                  ) : (
                    <span className={pnlClassName(row.unrealizedPnlPercent)}>
                      {formatSignedPercent(row.unrealizedPnlPercent)}
                    </span>
                  )}
                </Fact>
              ) : null}
            </dl>
          </details>
        </div>
        {reminder ? (
          <details className="rounded-lg border border-caution/40 p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              <Trans id="reviews.reminder">
                You flagged this quarter last time. Read your notes
              </Trans>
            </summary>
            <p className="mt-2 whitespace-pre-wrap wrap-anywhere text-muted-foreground">
              {reminder.notes ?? (
                <Trans id="reviews.historyNoNotes">No notes.</Trans>
              )}
            </p>
          </details>
        ) : null}
        <ReviewEditorForm
          onDirtyChange={setDirty}
          ticker={row.ticker}
          period={period}
          review={current}
          saving={saving}
          layout="wide"
          showHint={false}
          guided
          saveLabel={
            onSkip ? (
              <Trans id="reviews.saveNext">Save and go to the next</Trans>
            ) : undefined
          }
          onSave={onSave}
          onRemove={onRemove}
        />

        {history.length ? (
          <details className="space-y-3 border-t pt-4">
            <summary className="w-fit cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-ring">
              <Trans id="reviews.historyTitle">What you wrote before</Trans>
            </summary>
            <ul className="space-y-3">
              {history.map((review) => (
                <li key={review.period} className="flex gap-3 text-sm">
                  <span
                    className={cn(
                      "flex h-7 w-10 shrink-0 items-center justify-center rounded text-xs font-medium tabular-nums",
                      review.grade === null
                        ? "border text-muted-foreground"
                        : gradeToneClass(review.grade),
                    )}
                  >
                    {review.grade === null
                      ? "—"
                      : formatDecimalInput(review.grade)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {formatQuarterTitle(toQuarter(review.period))}
                      {review.fairValue ? (
                        <span className="ml-2 font-normal text-muted-foreground tabular-nums">
                          <Trans id="reviews.historyFairValue">
                            fair value{" "}
                            {formatMoney(review.fairValue, row.currency)}
                          </Trans>
                        </span>
                      ) : null}
                    </p>
                    <p className="whitespace-pre-line break-words text-muted-foreground">
                      {review.notes ?? (
                        <Trans id="reviews.historyNoNotes">No notes.</Trans>
                      )}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}
