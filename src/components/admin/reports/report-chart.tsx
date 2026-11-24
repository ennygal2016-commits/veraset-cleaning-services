"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatTick, formatValue } from "@/lib/reports/format";
import type { ChartSpec } from "@/lib/reports/types";

/** Validated categorical order — tokens --chart-1…5 in globals.css. */
const COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];
const axisTick = { fill: "var(--ink-muted)", fontSize: 12 };

/**
 * One chart per report, one y-axis (never dual). Bars ≤ 24 px with 4 px rounded data-ends, 2 px lines,
 * hairline grid, hover tooltip, legend for ≥ 2 series. The table below the chart is the accessible view,
 * so the chart itself is aria-hidden.
 */
export function ReportChart({ chart }: { chart: ChartSpec }) {
  const series = chart.series.slice(0, 5);
  const fmt = (v: number) => formatTick(v, chart.yFormat);
  const tooltip = (
    <Tooltip
      cursor={
        chart.kind === "line"
          ? { stroke: "var(--line-strong)", strokeWidth: 1 }
          : { fill: "var(--green-tint)" }
      }
      formatter={(v, name) => [
        formatValue(Number(v), series.find((s) => s.label === name)?.format ?? chart.yFormat),
        name,
      ]}
      contentStyle={{
        borderRadius: 12,
        border: "1px solid var(--line)",
        fontSize: 13,
        color: "var(--ink)",
      }}
      labelStyle={{ color: "var(--ink)", fontWeight: 600 }}
    />
  );
  const legend =
    series.length > 1 ? (
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2" aria-hidden>
        {series.map((s, i) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className="size-3 rounded-[3px]" style={{ background: COLORS[i] }} />
            {s.label}
          </li>
        ))}
      </ul>
    ) : null;

  if (chart.kind === "hbar") {
    const h = Math.max(160, Math.min(chart.data.length, 15) * 34 + 24);
    return (
      <div aria-hidden>
        <div style={{ height: h }} className="w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chart.data.slice(0, 15)}
              layout="vertical"
              margin={{ top: 4, right: 24, bottom: 4, left: 8 }}
            >
              <CartesianGrid horizontal={false} stroke="var(--line)" />
              <XAxis
                type="number"
                tickLine={false}
                axisLine={false}
                tick={axisTick}
                tickFormatter={fmt}
              />
              <YAxis
                type="category"
                dataKey={chart.x}
                width={150}
                tickLine={false}
                axisLine={false}
                tick={axisTick}
              />
              {tooltip}
              <Bar
                dataKey={series[0]!.key}
                name={series[0]!.label}
                fill={COLORS[0]}
                radius={[0, 4, 4, 0]}
                maxBarSize={24}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  return (
    <div aria-hidden>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chart.kind === "line" ? (
            <LineChart data={chart.data} margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey={chart.x}
                tickLine={false}
                axisLine={false}
                tick={axisTick}
                minTickGap={16}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={56}
                tick={axisTick}
                tickFormatter={fmt}
              />
              {tooltip}
              {series.map((s, i) => (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  stroke={COLORS[i]}
                  strokeWidth={2}
                  dot={
                    chart.data.length <= 24
                      ? { r: 4, strokeWidth: 2, stroke: "var(--surface)", fill: COLORS[i] }
                      : false
                  }
                  activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--surface)" }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          ) : (
            <BarChart
              data={chart.data}
              margin={{ top: 8, right: 12, bottom: 0, left: 4 }}
              barGap={2}
              barCategoryGap="20%"
            >
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey={chart.x}
                tickLine={false}
                axisLine={false}
                tick={axisTick}
                minTickGap={12}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={56}
                tick={axisTick}
                tickFormatter={fmt}
              />
              {tooltip}
              {series.map((s, i) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={COLORS[i]}
                  stackId={chart.kind === "stacked" ? "a" : undefined}
                  // Stacks: only the top segment is rounded; a 2 px surface gap separates segments.
                  radius={
                    chart.kind === "stacked"
                      ? i === series.length - 1
                        ? [4, 4, 0, 0]
                        : [0, 0, 0, 0]
                      : [4, 4, 0, 0]
                  }
                  stroke={chart.kind === "stacked" ? "var(--surface)" : undefined}
                  strokeWidth={chart.kind === "stacked" ? 2 : 0}
                  maxBarSize={24}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      {legend}
    </div>
  );
}
