import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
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
  formatMoney,
  formatSignedPercent,
  formatTradeDate,
  formatWeight,
  pnlClassName,
} from "@/lib/format";
import { formatQuarterTitle, toQuarter } from "@/lib/quarters";
import { cn } from "@/lib/utils";
import type { ReviewItem } from "./types";

/** Earlier quarters shown next to the form. */
const HISTORY = 4;

function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium tabular-nums">
        {children}
      </dd>
    </div>
  );
}

/** Everything needed to grade one company's quarter without leaving it. */
export function ReviewDesk({
  item,
  saving,
  onSave,
  onRemove,
  onSkip,
}: {
  item: ReviewItem;
  saving: boolean;
  onSave: (input: ReviewSaveInput) => void;
  onRemove: (input: { ticker: string; period: string }) => void;
  onSkip?: () => void;
}) {
  const { row, cycle } = item;
  const period = cycle.period;

  if (period === null) return null;

  const quarter = formatQuarterTitle(toQuarter(period));
  const current = row.reviews.find((review) => review.period === period);
  const history = row.reviews
    .filter((review) => review.period < period)
    .sort((a, b) => b.period.localeCompare(a.period))
    .slice(0, HISTORY);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <AssetLogo
            ticker={row.ticker}
            assetClass={row.assetClass}
            currency={row.currency}
          />
          <h2 className="text-lg">
            <AssetLink ticker={row.ticker}>{row.ticker}</AssetLink>
          </h2>
          <ExternalAssetLinksMenu
            ticker={row.ticker}
            assetClass={row.assetClass}
            currency={row.currency}
          />
        </CardTitle>
        <CardDescription>
          <Trans id="reviews.deskDescription">
            {quarter} results. Use the links to open the company&apos;s investor
            relations page.
          </Trans>
        </CardDescription>
        {onSkip ? (
          <CardAction>
            <Button type="button" variant="ghost" size="sm" onClick={onSkip}>
              <Trans id="reviews.skip">Skip for now</Trans>
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-6">
        <dl className="grid grid-cols-2 gap-4 rounded-lg border bg-muted/30 px-4 py-3 sm:grid-cols-4">
          <Fact
            label={<Trans id="reviews.factWeight">Weight and target</Trans>}
          >
            {formatWeight(row.currentWeight)}{" "}
            <span className="font-normal text-muted-foreground">
              {row.targetWeight === null ? null : (
                <Trans id="overview.exposureOfTarget">
                  of {formatWeight(row.targetWeight)}
                </Trans>
              )}
            </span>
          </Fact>
          <Fact label={<Trans id="reviews.factResult">Open result</Trans>}>
            {row.unrealizedPnlPercent === null ? (
              "—"
            ) : (
              <span className={pnlClassName(row.unrealizedPnlPercent)}>
                {formatSignedPercent(row.unrealizedPnlPercent)}
              </span>
            )}
          </Fact>
          <Fact label={<Trans id="reviews.factPrice">Price now</Trans>}>
            {row.marketPrice === null
              ? "—"
              : formatMoney(row.marketPrice, row.currency)}
          </Fact>
          <Fact label={<Trans id="reviews.factNext">Next results</Trans>}>
            {cycle.nextResultDate === null
              ? "—"
              : formatTradeDate(cycle.nextResultDate)}
          </Fact>
        </dl>

        <ReviewEditorForm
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

        <section className="space-y-3 border-t pt-5">
          <h3 className="text-sm font-medium">
            <Trans id="reviews.historyTitle">What you wrote before</Trans>
          </h3>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <Trans id="reviews.historyEmpty">
                This is the first review of this company.
              </Trans>
            </p>
          ) : (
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
                    {review.grade === null ? "—" : Number(review.grade)}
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
          )}
        </section>
      </CardContent>
    </Card>
  );
}
