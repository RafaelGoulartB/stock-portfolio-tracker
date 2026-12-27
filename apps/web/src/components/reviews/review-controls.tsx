import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { ArrowDownAZ, ArrowDownWideNarrow, CalendarDays } from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ReviewScope, ReviewSort } from "./queue";

export function ReviewControls({
  scope,
  sort,
  onChange,
  disabled,
  partial,
}: {
  partial: boolean;
  disabled: boolean;
  scope: ReviewScope;
  sort: ReviewSort;
  onChange: (scope: ReviewScope, sort: ReviewSort) => void;
}) {
  const { i18n } = useLingui();
  const scopes = {
    held: <Trans id="reviews.held">In portfolio</Trans>,
    watch: <Trans id="reviews.watch">Watch only</Trans>,
    all: <Trans id="reviews.all">All</Trans>,
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <ToggleGroup
        disabled={disabled}
        type="single"
        variant="outline"
        value={scope}
        onValueChange={(value) => {
          if (value) onChange(value as ReviewScope, sort);
        }}
        aria-label={i18n._(
          t({ id: "reviews.filterLabel", message: "Filter assets" }),
        )}
        className="max-sm:w-full"
      >
        {Object.entries(scopes).map(([value, label]) => (
          <ToggleGroupItem
            key={value}
            value={value}
            className="flex-auto px-2 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground max-sm:text-xs sm:px-3"
          >
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="flex items-center gap-2 max-sm:w-full">
        <Label htmlFor="review-sort" className="text-muted-foreground">
          <Trans id="reviews.sortLabel">Sort by</Trans>
        </Label>
        <Select
          disabled={disabled}
          value={sort}
          onValueChange={(value) => onChange(scope, value as ReviewSort)}
        >
          <SelectTrigger id="review-sort" className="flex-1 sm:min-w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="date">
              <CalendarDays aria-hidden="true" />
              <Trans id="reviews.sortDate">Next release first</Trans>
            </SelectItem>
            {scope !== "watch" && !partial ? (
              <SelectItem value="weight">
                <ArrowDownWideNarrow aria-hidden="true" />
                <Trans id="reviews.sortWeight">Highest weight</Trans>
              </SelectItem>
            ) : null}
            <SelectItem value="ticker">
              <ArrowDownAZ aria-hidden="true" />
              <Trans id="reviews.sortTicker">Ticker (A–Z)</Trans>
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
