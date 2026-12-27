import { Trans } from "@lingui/react/macro";
import type { AllocationRow } from "@portifolio-tracker/shared";
import { Check } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { gradeToneClass } from "@/components/allocation/quarter-review-cell";
import { AssetLogo } from "@/components/asset-logo";
import { Card } from "@/components/ui/card";
import { formatWeight } from "@/lib/format";
import { formatDecimalInput } from "@/lib/numeric-input";
import { cn } from "@/lib/utils";
import type { ReviewItem } from "./queue";
import { ReviewDate } from "./review-date";

function QueueAsset({
  row,
  cycle,
}: {
  row: AllocationRow;
  cycle?: ReviewItem["cycle"];
}) {
  const grade =
    row.reviews.find((review) => review.period === cycle?.period)?.grade ??
    null;

  return (
    <>
      <AssetLogo
        ticker={row.ticker}
        assetClass={row.assetClass}
        currency={row.currency}
        className="size-6"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-medium">
          <span className="truncate">{row.ticker}</span>
          {cycle?.status === "done" ? (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-0.5 rounded px-1 text-xs tabular-nums",
                gradeToneClass(grade),
              )}
            >
              <Check className="size-3" aria-hidden="true" />
              <span className="sr-only">
                <Trans id="reviews.queueDone">Graded</Trans>
              </span>
              {formatDecimalInput(grade)}
            </span>
          ) : cycle ? (
            <span className="sr-only">
              <Trans id="reviews.queueDue">To grade</Trans>
            </span>
          ) : null}
        </span>
        <span className="block text-xs text-muted-foreground tabular-nums">
          {row.hasPosition ? (
            row.plan.weight === null ? (
              <Trans id="reviews.held">In portfolio</Trans>
            ) : (
              <Trans id="overview.agendaWeight">
                {formatWeight(row.plan.weight)} of the portfolio
              </Trans>
            )
          ) : (
            <Trans id="reviews.watch">Watch only</Trans>
          )}
        </span>
      </span>
    </>
  );
}

const rowClass =
  "flex w-full items-center gap-2 border-l-2 border-transparent px-2 py-2 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:gap-2.5 sm:px-3";

export function ReviewQueue({
  scheduled,
  unscheduled,
  selected,
  onSelect,
  disabled,
}: {
  disabled: boolean;
  scheduled: ReviewItem[];
  unscheduled: AllocationRow[];
  selected: string | null;
  onSelect: (ticker: string) => void;
}) {
  const activeButton = useRef<HTMLButtonElement>(null);
  const previous = useRef(selected);

  // Start each new sort at the top. On Skip or Save scroll only the queue,
  // keeping the editor in place even when it sits below the list on mobile.
  useLayoutEffect(() => {
    if (previous.current === selected) return;
    previous.current = selected;
    const button = activeButton.current;
    const list = button?.offsetParent;
    if (!button || !list) return;

    const bottom = button.offsetTop + button.offsetHeight;
    if (button.offsetTop < list.scrollTop) list.scrollTop = button.offsetTop;
    else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight;
    }
  }, [selected]);

  return (
    <Card className="gap-0 overflow-hidden py-0 lg:sticky lg:top-20">
      <h2 className="flex items-center justify-between border-b px-3 py-2.5 text-xs font-medium text-muted-foreground">
        <span>
          <Trans id="allocation.colTicker">Asset</Trans>
        </span>
        <span>
          <Trans id="reviews.factNext">Next results</Trans>
        </span>
      </h2>
      <ul className="relative max-h-56 overflow-y-auto lg:max-h-[calc(100svh-9rem)]">
        {scheduled.map(({ row, cycle }) => (
          <li key={row.ticker}>
            <button
              ref={selected === row.ticker ? activeButton : undefined}
              type="button"
              disabled={disabled}
              aria-current={selected === row.ticker ? "true" : undefined}
              onClick={() => onSelect(row.ticker)}
              className={cn(
                rowClass,
                selected === row.ticker && "border-primary bg-accent",
              )}
            >
              <QueueAsset row={row} cycle={cycle} />
              <span className="shrink-0 self-start text-right text-[13px] leading-5 font-medium">
                <ReviewDate cycle={cycle} />
              </span>
            </button>
          </li>
        ))}
        {unscheduled.map((row) => (
          <li key={row.ticker}>
            <button
              ref={selected === row.ticker ? activeButton : undefined}
              type="button"
              disabled={disabled}
              aria-current={selected === row.ticker ? "true" : undefined}
              onClick={() => onSelect(row.ticker)}
              className={cn(
                rowClass,
                selected === row.ticker && "border-primary bg-accent",
              )}
            >
              <QueueAsset row={row} />
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Trans id="reviews.noDate">No date available</Trans>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
