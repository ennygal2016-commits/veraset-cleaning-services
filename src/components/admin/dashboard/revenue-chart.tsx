"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatCents } from "@/lib/money";

/** Revenue collected per week, last 8 weeks (current week highlighted in sun). Colours = CSS tokens. */
export function RevenueChart({ weeks }: { weeks: { label: string; cents: number }[] }) {
  const total = weeks.reduce((s, w) => s + w.cents, 0);
  return (
    <figure className="flex flex-col gap-2">
      <div className="h-56 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={weeks} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--ink-muted)", fontSize: 12 }}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={48}
              tick={{ fill: "var(--ink-muted)", fontSize: 12 }}
              tickFormatter={(c: number) =>
                c >= 1_000_000
                  ? `$${Math.round(c / 100_000)}k`
                  : c >= 100_000
                    ? `$${(c / 100_000).toFixed(1)}k`
                    : `$${Math.round(c / 100)}`
              }
            />
            <Tooltip
              cursor={{ fill: "var(--green-tint)" }}
              formatter={(c) => [formatCents(Number(c)), "Revenue"]}
              contentStyle={{ borderRadius: 12, border: "1px solid var(--line)", fontSize: 13 }}
            />
            <Bar dataKey="cents" radius={[6, 6, 0, 0]} maxBarSize={36}>
              {weeks.map((w, i) => (
                <Cell key={w.label} fill={i === weeks.length - 1 ? "var(--sun)" : "var(--green)"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* Screen-reader version of the chart */}
      <table className="sr-only">
        <caption>Revenue collected per week, last 8 weeks</caption>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.label}>
              <th scope="row">Week of {w.label}</th>
              <td>{formatCents(w.cents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="text-sm text-ink-muted">
        {formatCents(total)} collected over 8 weeks · current week in yellow
      </figcaption>
    </figure>
  );
}
