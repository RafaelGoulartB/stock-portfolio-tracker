import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { BenchmarkId } from "@portifolio-tracker/shared";
import { useMemo } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  type CurrencyCode,
  formatPercentAxis,
  formatSignedPercent,
  pnlClassName,
} from "@/lib/format";
import {
  BENCHMARK_LINES,
  BENCHMARK_NAMES,
  type BenchmarkData,
  isCompared,
  type ReturnChartChoice,
} from "./benchmarks";
import { NoReturnYet, TooltipRow } from "./performance-primitives";
import { type MonthRow, signedOrZero } from "./types";

type ReturnPoint = {
  label: string;
  fullLabel: string;
  portfolio: number | null;
  drawdown: number | null;
} & Partial<Record<BenchmarkId, number | null>>;

/** Price return of the history, replaced by the total one when it is drawn. */
function returnPoints(
  rows: MonthRow[],
  comparison: BenchmarkData | undefined,
  withDividends: boolean,
): ReturnPoint[] {
  const total = new Map(
    withDividends
      ? comparison?.total?.months.map((month) => [month.key, month])
      : [],
  );
  const benchmarks = (comparison?.benchmarks ?? [])
    .filter(isCompared)
    .map(({ id, months }) => ({
      id,
      byKey: new Map(months.map((month) => [month.key, month])),
    }));
  const ratio = (value: string | null | undefined) =>
    value == null ? null : Number(value);

  return rows
    .map((row) =>
      row.opening
        ? {
            label: row.label,
            fullLabel: row.fullLabel,
            portfolio: 0,
            drawdown: 0,
            ...Object.fromEntries(benchmarks.map(({ id }) => [id, 0])),
          }
        : {
            label: row.label,
            fullLabel: row.fullLabel,
            portfolio: withDividends
              ? ratio(total.get(row.key)?.cumulativeReturn)
              : row.cumulativeReturn,
            drawdown: withDividends
              ? ratio(total.get(row.key)?.drawdown)
              : row.drawdown,
            ...Object.fromEntries(
              benchmarks.map(({ id, byKey }) => [
                id,
                ratio(byKey.get(row.key)?.cumulativeReturn),
              ]),
            ),
          },
    )
    .filter((point) => point.portfolio != null);
}

/**
 * Compounded time-weighted return next to the chosen benchmarks, and the
 * distance from the running peak shaded underneath when asked for. All are
 * percentages over the same month ends, so they share one axis.
 */
export function CumulativeChart({
  rows,
  comparison,
  choice,
}: {
  rows: MonthRow[];
  comparison: BenchmarkData | undefined;
  choice: ReturnChartChoice;
}) {
  const withDividends = choice.basis === "total" && comparison?.total != null;
  const points = useMemo(
    () => returnPoints(rows, comparison, withDividends),
    [rows, comparison, withDividends],
  );
  const shown = (comparison?.benchmarks ?? []).filter(
    (entry) => isCompared(entry) && choice.benchmarks.includes(entry.id),
  );
  const config: ChartConfig = {
    portfolio: {
      label: t({ id: "performance.portfolioLine", message: "Your portfolio" }),
      color: "var(--chart-primary)",
    },
    drawdown: {
      label: t({ id: "performance.drawdown", message: "Drawdown" }),
      color: "var(--loss)",
    },
    ...Object.fromEntries(
      shown.map(({ id }) => [
        id,
        { label: BENCHMARK_NAMES[id], color: BENCHMARK_LINES[id].color },
      ]),
    ),
  };

  if (points.length === 0 || (rows[0]?.opening && points.length === 1)) {
    return <NoReturnYet />;
  }

  return (
    <ChartContainer config={config} className="aspect-auto h-[288px] w-full">
      <ComposedChart data={points} margin={{ left: 4, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={12}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={52}
          tickCount={5}
          tickFormatter={(value: number) => formatPercentAxis(value)}
        />
        <ReferenceLine
          y={0}
          stroke="var(--muted-foreground)"
          strokeOpacity={0.5}
        />
        <ChartTooltip
          cursor={{ stroke: "var(--border)" }}
          content={
            <ChartTooltipContent
              labelFormatter={(_label, payload) =>
                (payload?.[0]?.payload as ReturnPoint | undefined)?.fullLabel ??
                ""
              }
              formatter={(value, name) => {
                if (value == null) {
                  return null;
                }

                const text = formatSignedPercent(String(value));

                if (name === "drawdown") {
                  return (
                    <TooltipRow
                      color="var(--loss)"
                      label={
                        <Trans id="performance.drawdownFromPeak">
                          From the peak
                        </Trans>
                      }
                      value={text}
                    />
                  );
                }

                if (name === "portfolio") {
                  return (
                    <TooltipRow
                      color="var(--chart-primary)"
                      label={
                        withDividends ? (
                          <Trans id="performance.portfolioWithDividends">
                            Your portfolio, with dividends
                          </Trans>
                        ) : (
                          <Trans id="performance.portfolioPriceOnly">
                            Your portfolio, prices only
                          </Trans>
                        )
                      }
                      value={text}
                      valueClassName={pnlClassName(String(value))}
                    />
                  );
                }

                const id = name as BenchmarkId;

                return (
                  <TooltipRow
                    color={BENCHMARK_LINES[id].color}
                    dashed
                    label={BENCHMARK_NAMES[id]}
                    value={text}
                  />
                );
              }}
            />
          }
        />
        {choice.drawdown ? (
          <Area
            dataKey="drawdown"
            type="monotone"
            stroke="var(--loss)"
            strokeOpacity={0.5}
            strokeWidth={1}
            fill="var(--loss)"
            fillOpacity={0.14}
            dot={false}
            activeDot={false}
            isAnimationActive={false}
          />
        ) : null}
        {shown.map(({ id }) => (
          <Line
            key={id}
            dataKey={id}
            type="monotone"
            stroke={BENCHMARK_LINES[id].color}
            strokeWidth={2}
            strokeDasharray={BENCHMARK_LINES[id].dash}
            dot={false}
            activeDot={{ r: 3 }}
            isAnimationActive={false}
          />
        ))}
        <Line
          dataKey="portfolio"
          type="monotone"
          stroke="var(--chart-primary)"
          strokeWidth={2.5}
          dot={points.length === 1 ? { r: 3 } : false}
          activeDot={{ r: 3 }}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ChartContainer>
  );
}

/** One bar per month: its own return, contributions removed. */
export function MonthlyReturnChart({
  rows,
  currency,
}: {
  rows: MonthRow[];
  currency: CurrencyCode;
}) {
  const points = rows.filter((row) => row.monthlyReturn != null);
  const config: ChartConfig = {
    monthlyReturn: {
      label: t({ id: "performance.monthlyReturn", message: "Monthly return" }),
    },
  };

  if (points.length === 0 || (rows[0]?.opening && points.length === 1)) {
    return <NoReturnYet />;
  }

  return (
    <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
      <BarChart data={points} margin={{ left: 4, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={8}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={52}
          tickCount={5}
          tickFormatter={(value: number) => formatPercentAxis(value)}
        />
        <ReferenceLine y={0} stroke="var(--border)" />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", fillOpacity: 0.4 }}
          content={
            <ChartTooltipContent
              labelFormatter={(_label, payload) =>
                (payload?.[0]?.payload as MonthRow | undefined)?.fullLabel ?? ""
              }
              formatter={(_value, _name, item) => {
                const row = item.payload as MonthRow | undefined;

                if (!row || row.monthlyReturn == null) {
                  return null;
                }

                return (
                  <div className="w-full space-y-1.5">
                    <TooltipRow
                      color={
                        row.monthlyReturn < 0 ? "var(--loss)" : "var(--gain)"
                      }
                      label={
                        <Trans id="performance.monthlyReturn">
                          Monthly return
                        </Trans>
                      }
                      value={formatSignedPercent(String(row.monthlyReturn))}
                      valueClassName={pnlClassName(String(row.monthlyReturn))}
                    />
                    {row.result != null ? (
                      <TooltipRow
                        color="var(--border)"
                        label={
                          <Trans id="performance.monthResult">Result</Trans>
                        }
                        value={signedOrZero(String(row.result), currency)}
                        valueClassName={pnlClassName(String(row.result))}
                      />
                    ) : null}
                  </div>
                );
              }}
            />
          }
        />
        <Bar
          dataKey="monthlyReturn"
          radius={[4, 4, 4, 4]}
          maxBarSize={26}
          isAnimationActive={false}
        >
          {points.map((row) => (
            <Cell
              key={row.key}
              fill={
                (row.monthlyReturn ?? 0) < 0 ? "var(--loss)" : "var(--gain)"
              }
            />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
