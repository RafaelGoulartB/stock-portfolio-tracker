import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  BENCHMARK_LINES,
  BENCHMARK_NAMES,
  type BenchmarkData,
  isCompared,
  orderedBenchmarks,
  type ReturnChartChoice,
} from "./benchmarks";

/** Legend sample drawn exactly like its line in the chart. */
function LineSample({ color, dash }: { color: string; dash?: string }) {
  return (
    <svg
      width="22"
      height="4"
      viewBox="0 0 22 4"
      className="shrink-0"
      aria-hidden="true"
    >
      <line
        x1="0"
        y1="2"
        x2="22"
        y2="2"
        stroke={color}
        strokeWidth={dash ? 2 : 2.5}
        strokeDasharray={dash}
      />
    </svg>
  );
}

const CHIP =
  "h-8 gap-1.5 rounded-md border px-2.5 text-xs text-muted-foreground data-[state=on]:text-foreground data-[state=off]:border-dashed [&_svg]:data-[state=off]:opacity-50";

/** The chart's legend, whose entries also turn each line on and off. */
export function ReturnChartControls({
  comparison,
  choice,
  onChange,
}: {
  comparison: BenchmarkData | undefined;
  choice: ReturnChartChoice;
  onChange: (choice: ReturnChartChoice) => void;
}) {
  const { i18n } = useLingui();
  const hasTotal = comparison?.total != null;
  const basis = hasTotal ? choice.basis : "price";

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium">
          <LineSample color="var(--chart-primary)" />
          <Trans id="performance.portfolioLine">Your portfolio</Trans>
        </span>
        {hasTotal ? (
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={basis}
            onValueChange={(value) =>
              value &&
              onChange({
                ...choice,
                basis: value as ReturnChartChoice["basis"],
              })
            }
            aria-label={i18n._(
              t({
                id: "performance.returnBasis",
                message: "What the portfolio return counts",
              }),
            )}
          >
            <ToggleGroupItem value="total" className="flex-none px-2.5 text-xs">
              <Trans id="performance.basisTotal">With dividends</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem value="price" className="flex-none px-2.5 text-xs">
              <Trans id="performance.basisPrice">Prices only</Trans>
            </ToggleGroupItem>
          </ToggleGroup>
        ) : (
          <span className="text-xs text-muted-foreground">
            <Trans id="performance.basisPrice">Prices only</Trans>
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="multiple"
          value={choice.benchmarks}
          onValueChange={(ids) =>
            onChange({ ...choice, benchmarks: orderedBenchmarks(ids) })
          }
          className="flex-wrap gap-2"
          aria-label={i18n._(
            t({
              id: "performance.benchmarkLines",
              message: "Benchmarks on the chart",
            }),
          )}
        >
          {(comparison?.benchmarks ?? []).map((entry) => (
            <ToggleGroupItem
              key={entry.id}
              value={entry.id}
              disabled={!isCompared(entry)}
              className={`${CHIP} flex-none first:rounded-md last:rounded-md`}
            >
              <LineSample {...BENCHMARK_LINES[entry.id]} />
              {BENCHMARK_NAMES[entry.id]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Toggle
          pressed={choice.drawdown}
          onPressedChange={(drawdown) => onChange({ ...choice, drawdown })}
          className={CHIP}
        >
          <span
            className="size-2.5 rounded-[2px] bg-loss/30"
            aria-hidden="true"
          />
          <Trans id="performance.showDrawdown">Drop from the peak</Trans>
        </Toggle>
      </div>
    </div>
  );
}
