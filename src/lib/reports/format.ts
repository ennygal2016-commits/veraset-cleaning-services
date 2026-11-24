/** Value formatting for report tables, charts, CSV and PDF (pure, client-safe). */
import type { ValueFormat } from "./types";

const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const moneyRound = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  maximumFractionDigits: 0,
});
const int = new Intl.NumberFormat("en-CA");
const dec = new Intl.NumberFormat("en-CA", { maximumFractionDigits: 2 });

/** pct values are stored as basis points (1234 = 12.34%). hours values are minutes. */
export function formatValue(v: number | string | null | undefined, f: ValueFormat): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return v;
  switch (f) {
    case "cents":
      return money.format(v / 100);
    case "count":
      return int.format(v);
    case "pct":
      return `${(v / 100).toFixed(1)}%`;
    case "hours":
      return `${dec.format(Math.round((v / 60) * 10) / 10)} h`;
    case "decimal":
      return dec.format(v);
    default:
      return String(v);
  }
}

/** Compact axis ticks: $12K, 1.2K, 35%, 120 h. */
export function formatTick(v: number, f: ValueFormat): string {
  const compact = (n: number) =>
    Math.abs(n) >= 10_000
      ? `${Math.round(n / 1000)}K`
      : Math.abs(n) >= 1000
        ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`
        : `${Math.round(n)}`;
  switch (f) {
    case "cents":
      return Math.abs(v) >= 100_000 ? `$${compact(v / 100)}` : moneyRound.format(v / 100);
    case "pct":
      return `${Math.round(v / 100)}%`;
    case "hours":
      return `${compact(v / 60)} h`;
    default:
      return compact(v);
  }
}

/** CSV cell: plain numbers (dollars with 2 decimals, percent with 1, hours with 2) so spreadsheets can sum them. */
export function csvValue(v: number | string | null | undefined, f: ValueFormat): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  switch (f) {
    case "cents":
      return (v / 100).toFixed(2);
    case "pct":
      return (v / 100).toFixed(1);
    case "hours":
      return (v / 60).toFixed(2);
    default:
      return String(v);
  }
}

/** Ratio as basis points (half-up), null when the denominator is 0. */
export const bps = (num: number, den: number): number | null =>
  den ? Math.round((num * 10_000) / den) : null;
