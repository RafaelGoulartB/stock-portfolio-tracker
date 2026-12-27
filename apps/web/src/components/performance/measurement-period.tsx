import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { CalendarDays, Info } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney, formatTradeDate } from "@/lib/format";
import { fullMonthLabel, type PerformanceData } from "./types";

type Coverage = Pick<
  PerformanceData["quotes"],
  "missing" | "manual" | "carried"
>;

export function hasPriceGaps(quotes: Coverage) {
  return (
    quotes.manual.length + quotes.missing.length + quotes.carried.length > 0
  );
}

export function HistoryCoverage({ quotes }: { quotes: Coverage }) {
  if (!hasPriceGaps(quotes)) return null;
  const manual = quotes.manual.join(", ");
  const missing = quotes.missing.join(", ");
  const carried = quotes.carried.join(", ");

  return (
    <details className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
      <summary className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-ring">
        <span className="font-medium">
          <Trans id="performance.estimates">Some prices are estimates.</Trans>
        </span>{" "}
        <span className="text-muted-foreground">
          <Trans id="performance.gapImpact">
            Returns and drawdowns may be distorted. See affected assets.
          </Trans>
        </span>
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
        {missing && (
          <li>
            <Trans id="performance.gapCost">
              Cost used in place of a missing close at least once for {missing}.
            </Trans>
          </li>
        )}
        {manual && (
          <li>
            <Trans id="performance.gapManual">
              A single manual price applied throughout the period for {manual}.
            </Trans>
          </li>
        )}
        {carried && (
          <li>
            <Trans id="performance.gapCarry">
              A close from an earlier month was carried forward for {carried}.
            </Trans>
          </li>
        )}
      </ul>
    </details>
  );
}

const FULL_PERIOD = "full";

export function MeasurementPeriod({
  data,
  afterMonth,
  onChange,
  pending,
}: {
  data: Pick<PerformanceData, "measurement"> & {
    opening: Pick<PerformanceData["opening"], "marketValue">;
    summary: Pick<PerformanceData["summary"], "asOf" | "displayCurrency">;
  };
  afterMonth: string | undefined;
  onChange: (month: string | undefined) => void;
  pending: boolean;
}) {
  const { i18n } = useLingui();
  const id = useId();
  const { measurement, summary } = data;
  const {
    firstDay,
    firstDayAssets: count,
    closingMonths,
    baselineAsOf,
    windowBaseline,
  } = measurement;
  const firstMonth = firstDay?.slice(0, 7);
  const first = firstDay && formatTradeDate(firstDay);
  const start = formatTradeDate(baselineAsOf);
  const end = formatTradeDate(summary.asOf);
  const value = formatMoney(data.opening.marketValue, summary.displayCurrency);
  const batch =
    !afterMonth && count > 1 && firstDay && firstDay > windowBaseline;
  if (!firstDay) return null;
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 id={id} className="flex items-center gap-2 text-sm font-medium">
            <CalendarDays
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Trans id="performance.startLabel">Opening close</Trans>
          </h2>
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {pending ? (
              <Trans id="performance.changing">
                Recalculating this period…
              </Trans>
            ) : afterMonth || firstDay <= baselineAsOf ? (
              <Trans id="performance.fromValue">
                {value} on {start} · Price changes through {end}
              </Trans>
            ) : (
              <Trans id="performance.fromFirst">
                First purchase on {first} · Price changes through {end}
              </Trans>
            )}
          </p>
        </div>
        {closingMonths.length > 0 && (
          <Select
            value={afterMonth ?? FULL_PERIOD}
            onValueChange={(month) =>
              onChange(month === FULL_PERIOD ? undefined : month)
            }
          >
            <SelectTrigger className="w-full sm:w-52" aria-labelledby={id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={FULL_PERIOD}>
                <Trans id="performance.full">Full window</Trans>
              </SelectItem>
              {closingMonths.map((key) => (
                <SelectItem key={key} value={key}>
                  {fullMonthLabel(key, i18n.locale)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {batch && firstMonth && (
        <div className="flex flex-wrap items-center gap-3 border-t pt-3">
          <p className="flex flex-1 basis-80 items-start gap-2 text-sm">
            <Info
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <span>
              <Trans id="performance.firstBatch">
                You recorded {count} assets on your first day. If this was an
                opening balance, the first month may include earlier gains or
                losses.
              </Trans>
              {closingMonths.length === 0 && (
                <>
                  {" "}
                  <Trans id="performance.waitClose">
                    Choose a starting point once that month ends.
                  </Trans>
                </>
              )}
            </span>
          </p>
          {closingMonths.includes(firstMonth) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-h-9 max-w-full whitespace-normal py-1.5"
              onClick={() => onChange(firstMonth)}
            >
              <Trans id="performance.skipImport">Exclude the first month</Trans>
            </Button>
          )}
        </div>
      )}
      {afterMonth && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          <Trans id="performance.keepsBasis">
            Returns and benchmarks start at the selected close. Open gains still
            use the original purchase cost. Cash and fixed income only count in
            today’s totals.
          </Trans>
        </p>
      )}
    </section>
  );
}
