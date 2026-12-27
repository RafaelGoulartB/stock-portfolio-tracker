import { Trans } from "@lingui/react/macro";
import { formatTradeDate } from "@/lib/format";
import type { ReviewItem } from "./queue";

export function ReviewDate({ cycle }: { cycle: ReviewItem["cycle"] }) {
  if (!cycle.nextResultDate) return null;

  return (
    <time dateTime={cycle.nextResultDate} className="tabular-nums">
      {formatTradeDate(cycle.nextResultDate)}
      {cycle.nextResultEstimated ? (
        <span className="block text-xs font-normal text-muted-foreground">
          <Trans id="reviews.estimated">Estimated</Trans>
        </span>
      ) : null}
    </time>
  );
}
