import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { useMemo } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from "recharts";
import {
  BENCHMARK_LINES,
  BENCHMARK_NAMES,
} from "@/components/performance/benchmarks";
import { TooltipRow } from "@/components/performance/performance-primitives";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  formatPercentAxis,
  formatSignedPercent,
  formatTradeDate,
} from "@/lib/format";
import { plainPercent, type RiskMeasurement } from "./types";

type Point = {
  weekEnd: string;
  portfolio: number;
  ibovespa: number | null;
};

const INDEX_LINE = BENCHMARK_LINES.ibovespa;

/** Round gridlines from zero down to just below the deepest point. */
function fallTicks(points: readonly Point[]): number[] {
  const deepest = -Math.min(
    ...points.map((point) => Math.min(point.portfolio, point.ibovespa ?? 0)),
  );
  const step =
    [0.01, 0.02, 0.05, 0.1].find((size) => deepest <= size * 5) ?? 0.2;
  const count = Math.max(1, Math.ceil(deepest / step));

  return Array.from({ length: count + 1 }, (_, i) => (i - count) * step);
}

function monthLabel(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(new Date(day));
}

/** How far below its previous high the mix was, week by week. */
export function FallChart({ measurement }: { measurement: RiskMeasurement }) {
  const { i18n } = useLingui();
  const points = useMemo<Point[]>(
    () =>
      measurement.curve.map((point) => ({
        weekEnd: point.weekEnd,
        portfolio: Number(point.portfolio),
        ibovespa: point.ibovespa === null ? null : Number(point.ibovespa),
      })),
    [measurement.curve],
  );
  const ticks = fallTicks(points);
  const portfolioName = i18n._(
    t({ id: "risk.todaysMix", message: "Today's mix" }),
  );
  const config: ChartConfig = {
    portfolio: { label: portfolioName, color: "var(--chart-primary)" },
    ibovespa: { label: BENCHMARK_NAMES.ibovespa, color: INDEX_LINE.color },
  };
  const deepest = plainPercent(measurement.maxDrawdown.percent, i18n.locale);
  const index = measurement.ibovespa;

  return (
    <figure className="space-y-2">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          <Trans id="risk.chartTitle">Distance from the previous high</Trans>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-0.5 w-4 rounded-full bg-chart-primary"
            aria-hidden="true"
          />
          {portfolioName}
        </span>
        {index ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-4 border-t-2 border-dashed"
              style={{ borderColor: INDEX_LINE.color }}
              aria-hidden="true"
            />
            {BENCHMARK_NAMES.ibovespa}
          </span>
        ) : null}
      </figcaption>
      <div
        role="img"
        aria-label={i18n._(
          t({
            id: "risk.chartLabel",
            message: `Weekly distance of today's mix from its previous high over two years. The deepest point is ${deepest} below.`,
          }),
        )}
      >
        <ChartContainer config={config} className="aspect-auto h-60 w-full">
          <ComposedChart data={points} margin={{ left: 4, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="weekEnd"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={40}
              tickFormatter={(day: string) => monthLabel(day, i18n.locale)}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={48}
              ticks={ticks}
              domain={[ticks[0], 0]}
              tickFormatter={(value: number) => formatPercentAxis(value)}
            />
            <ChartTooltip
              cursor={{ stroke: "var(--border)" }}
              content={
                <ChartTooltipContent
                  labelFormatter={(_label, payload) => {
                    const point = payload?.[0]?.payload as Point | undefined;

                    return point ? formatTradeDate(point.weekEnd) : "";
                  }}
                  formatter={(value, name) =>
                    value == null ? null : (
                      <TooltipRow
                        color={
                          name === "ibovespa"
                            ? INDEX_LINE.color
                            : "var(--chart-primary)"
                        }
                        dashed={name === "ibovespa"}
                        label={
                          name === "ibovespa"
                            ? BENCHMARK_NAMES.ibovespa
                            : portfolioName
                        }
                        value={formatSignedPercent(String(value))}
                      />
                    )
                  }
                />
              }
            />
            <Area
              dataKey="portfolio"
              type="linear"
              stroke="var(--chart-primary)"
              strokeWidth={2}
              fill="var(--chart-primary)"
              fillOpacity={0.1}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
            {index ? (
              <Line
                dataKey="ibovespa"
                type="linear"
                stroke={INDEX_LINE.color}
                strokeWidth={2}
                strokeDasharray={INDEX_LINE.dash}
                dot={false}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            ) : null}
          </ComposedChart>
        </ChartContainer>
      </div>
    </figure>
  );
}
