import { Trans } from "@lingui/react/macro";
import { gradeToneClass } from "@/components/allocation/quarter-review-cell";
import { AssetLogo } from "@/components/asset-logo";
import { Card } from "@/components/ui/card";
import { formatWeight } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ReviewItem } from "./types";

function QueueGroup({
  title,
  items,
  selected,
  onSelect,
}: {
  title: React.ReactNode;
  items: ReviewItem[];
  selected: string | null;
  onSelect: (ticker: string) => void;
}) {
  if (items.length === 0) return null;

  return (
    <section>
      <h2 className="px-3 pt-3 pb-1.5 text-xs font-medium text-muted-foreground">
        {title}
      </h2>
      <ul>
        {items.map(({ row, cycle }) => {
          const grade =
            row.reviews.find((review) => review.period === cycle.period)
              ?.grade ?? null;

          return (
            <li key={row.ticker}>
              <button
                type="button"
                aria-current={selected === row.ticker ? "true" : undefined}
                onClick={() => onSelect(row.ticker)}
                className={cn(
                  "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  selected === row.ticker && "bg-accent",
                )}
              >
                <AssetLogo
                  ticker={row.ticker}
                  assetClass={row.assetClass}
                  currency={row.currency}
                  className="size-6"
                />
                <span className="min-w-0 flex-1 truncate font-medium">
                  {row.ticker}
                </span>
                {grade === null ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatWeight(row.currentWeight)}
                  </span>
                ) : (
                  <span
                    className={cn(
                      "min-w-7 rounded px-1.5 py-0.5 text-center text-xs font-medium tabular-nums",
                      gradeToneClass(grade),
                    )}
                  >
                    {Number(grade)}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Companies in the review cycle, the ungraded ones first and by size. */
export function ReviewQueue({
  due,
  done,
  selected,
  onSelect,
}: {
  due: ReviewItem[];
  done: ReviewItem[];
  selected: string | null;
  onSelect: (ticker: string) => void;
}) {
  return (
    <Card className="gap-0 overflow-hidden py-0 lg:sticky lg:top-20">
      <div className="max-h-56 overflow-y-auto pb-2 lg:max-h-[calc(100svh-7rem)]">
        <QueueGroup
          title={<Trans id="reviews.queueDue">To grade</Trans>}
          items={due}
          selected={selected}
          onSelect={onSelect}
        />
        <QueueGroup
          title={<Trans id="reviews.queueDone">Graded</Trans>}
          items={done}
          selected={selected}
          onSelect={onSelect}
        />
      </div>
    </Card>
  );
}
