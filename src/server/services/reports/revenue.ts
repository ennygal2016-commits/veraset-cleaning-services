/**
 * Revenue (cash basis = invoices PAID with paid date in range; accrual = invoices issued in range,
 * not draft/void) by period, service, city or client type, and MRR from recurring plans.
 * Invoice-level totals come straight from "Invoice" so they match the invoice list to the cent;
 * breakdowns use report_invoice_lines (discount allocated per line, exact per invoice).
 */
import "server-only";

import { Prisma } from "@prisma/client";

import { bps } from "@/lib/reports/format";
import { bucketOf, buckets, monthEnd, monthsIn, rangeLabel } from "@/lib/reports/range";
import type { ReportResult, Row } from "@/lib/reports/types";
import { db } from "@/server/db";

import { cachedReport, granularityOf, names, num, type ReportInput } from "./context";

type InvoiceRow = { id: string; day: string; net: number; tax: number; total: number };

async function invoices(input: ReportInput, basis: "paid" | "invoiced"): Promise<InvoiceRow[]> {
  const { from, to } = input.range;
  const rows = await db.$queryRaw<
    { id: string; day: Date; net: number; tax: number; total: number }[]
  >(
    basis === "paid"
      ? Prisma.sql`SELECT id, ("paidAt" AT TIME ZONE 'America/Toronto')::date AS day, ("subtotalCents" - "discountCents") AS net, "taxCents" AS tax, "totalCents" AS total
          FROM "Invoice" WHERE "deletedAt" IS NULL AND status::text = 'PAID'
          AND ("paidAt" AT TIME ZONE 'America/Toronto')::date BETWEEN ${from}::date AND ${to}::date`
      : Prisma.sql`SELECT id, "issueDate" AS day, ("subtotalCents" - "discountCents") AS net, "taxCents" AS tax, "totalCents" AS total
          FROM "Invoice" WHERE "deletedAt" IS NULL AND status::text NOT IN ('DRAFT', 'VOID')
          AND "issueDate" BETWEEN ${from}::date AND ${to}::date`,
  );
  return rows.map((r) => ({
    id: r.id,
    day: r.day.toISOString().slice(0, 10),
    net: num(r.net),
    tax: num(r.tax),
    total: num(r.total),
  }));
}

async function lines(input: ReportInput, basis: "paid" | "invoiced") {
  const { from, to } = input.range;
  const where =
    basis === "paid"
      ? Prisma.sql`status = 'PAID' AND paid_day BETWEEN ${from}::date AND ${to}::date`
      : Prisma.sql`issue_date BETWEEN ${from}::date AND ${to}::date`;
  return (
    await db.$queryRaw<
      {
        service_id: string | null;
        city_id: string | null;
        client_type: string;
        job_id: string | null;
        kind: string;
        net_cents: number;
      }[]
    >(
      Prisma.sql`SELECT service_id, city_id, client_type, job_id, kind, net_cents FROM report_invoice_lines WHERE ${where}`,
    )
  ).map((l) => ({ ...l, net_cents: num(l.net_cents) }));
}

export const revenueReport = cachedReport("revenue", async (input): Promise<ReportResult> => {
  const basis = input.filters.basis === "invoiced" ? "invoiced" : "paid";
  const group =
    (["service", "city", "client_type"] as const).find((g) => g === input.filters.group) ??
    "period";
  const [inv, ls] = await Promise.all([invoices(input, basis), lines(input, basis)]);
  const sum = (k: keyof Omit<InvoiceRow, "id" | "day">) => inv.reduce((s, r) => s + r[k], 0);
  const jobLines = ls.filter((l) => l.job_id && (l.kind === "SERVICE" || l.kind === "ADDON"));
  const jobs = new Set(jobLines.map((l) => l.job_id));
  const avgJob = jobs.size
    ? Math.round(jobLines.reduce((s, l) => s + l.net_cents, 0) / jobs.size)
    : null;
  const g = granularityOf(input);

  const kpis: ReportResult["kpis"] = [
    {
      label: basis === "paid" ? "Paid invoices (incl. HST)" : "Invoiced (incl. HST)",
      value: sum("total"),
      format: "cents",
    },
    { label: "Net revenue (before HST)", value: sum("net"), format: "cents" },
    { label: "HST", value: sum("tax"), format: "cents" },
    { label: "Invoices", value: inv.length, format: "count" },
    {
      label: "Average job value (before HST)",
      value: avgJob,
      format: "cents",
      hint: `${jobs.size} visits`,
    },
  ];
  const subtitle = `${rangeLabel(input.range)} · ${basis === "paid" ? "paid invoices by paid date" : "invoices by issue date"}`;

  if (group === "period") {
    const map = new Map(
      buckets(input.range, g).map((b) => [
        b.key,
        { period: b.label, invoices: 0, net: 0, tax: 0, total: 0 } as Row,
      ]),
    );
    for (const r of inv) {
      const row = map.get(bucketOf(r.day, g));
      if (!row) continue;
      row.invoices = num(row.invoices) + 1;
      row.net = num(row.net) + r.net;
      row.tax = num(row.tax) + r.tax;
      row.total = num(row.total) + r.total;
    }
    const rows = [...map.values()];
    return {
      title: "Revenue",
      subtitle,
      kpis,
      chart: {
        kind: "bar",
        x: "period",
        series: [{ key: "net", label: "Net revenue", format: "cents" }],
        data: rows,
        yFormat: "cents",
      },
      table: {
        columns: [
          { key: "period", label: "Period", format: "text" },
          { key: "invoices", label: "Invoices", format: "count", align: "right" },
          { key: "net", label: "Net", format: "cents", align: "right" },
          { key: "tax", label: "HST", format: "cents", align: "right" },
          { key: "total", label: "Total", format: "cents", align: "right" },
        ],
        rows,
        totals: {
          period: "Total",
          invoices: inv.length,
          net: sum("net"),
          tax: sum("tax"),
          total: sum("total"),
        },
      },
    } satisfies ReportResult;
  }

  const keyOf = (l: (typeof ls)[number]) =>
    group === "service" ? l.service_id : group === "city" ? l.city_id : l.client_type;
  const lookup =
    group === "client_type"
      ? new Map([
          ["RESIDENTIAL", "Residential"],
          ["COMMERCIAL", "Commercial"],
        ])
      : await names(group, ls.map(keyOf));
  const agg = new Map<string, { net: number; jobs: Set<string> }>();
  for (const l of ls) {
    const k = keyOf(l) ?? "none";
    const a = agg.get(k) ?? { net: 0, jobs: new Set<string>() };
    a.net += l.net_cents;
    if (l.job_id && (l.kind === "SERVICE" || l.kind === "ADDON")) a.jobs.add(l.job_id);
    agg.set(k, a);
  }
  const total = [...agg.values()].reduce((s, a) => s + a.net, 0);
  const noun = group === "service" ? "Fees & other" : group === "city" ? "No city" : "Unknown";
  const rows: Row[] = [...agg.entries()]
    .map(([k, a]) => ({
      name: k === "none" ? noun : (lookup.get(k) ?? "Unknown"),
      net: a.net,
      share: bps(a.net, total),
      visits: a.jobs.size,
      avg: a.jobs.size ? Math.round(a.net / a.jobs.size) : null,
    }))
    .sort((a, b) => num(b.net) - num(a.net));
  const label = group === "service" ? "Service" : group === "city" ? "City" : "Client type";
  return {
    title: `Revenue by ${label.toLowerCase()}`,
    subtitle,
    kpis,
    chart: {
      kind: "hbar",
      x: "name",
      series: [{ key: "net", label: "Net revenue", format: "cents" }],
      data: rows.slice(0, 12),
      yFormat: "cents",
    },
    table: {
      columns: [
        { key: "name", label, format: "text" },
        { key: "net", label: "Net revenue", format: "cents", align: "right" },
        { key: "share", label: "Share", format: "pct", align: "right" },
        { key: "visits", label: "Visits", format: "count", align: "right" },
        { key: "avg", label: "Avg per visit", format: "cents", align: "right" },
      ],
      rows,
      totals: {
        name: "Total",
        net: total,
        share: total ? 10_000 : null,
        visits: jobs.size,
        avg: avgJob,
      },
    },
    notes: [
      "Net revenue is before HST, after discounts (shared across an invoice's lines). Fees and late fees have no service.",
    ],
  } satisfies ReportResult;
});

// ─── MRR ─────────────────────────────────────────────────────────────────────────
/** Visits per month by frequency (52/12, 26/12, 13/12, 1). Custom plans count as monthly. */
export const VISITS_PER_MONTH: Record<string, number> = {
  WEEKLY: 52 / 12,
  BIWEEKLY: 26 / 12,
  EVERY_4_WEEKS: 13 / 12,
  MONTHLY: 1,
  CUSTOM: 1,
};
export const monthlyValue = (priceCents: number, frequency: string) =>
  Math.round(priceCents * (VISITS_PER_MONTH[frequency] ?? 1));

export const mrrReport = cachedReport("mrr", async (input): Promise<ReportResult> => {
  const plans = await db.recurringPlan.findMany({
    where: { deletedAt: null, frequency: { not: "ONE_TIME" } },
    select: { frequency: true, priceCents: true, startDate: true, endDate: true, status: true },
  });
  const months = monthsIn(input.range).slice(-24);
  const FREQ = ["WEEKLY", "BIWEEKLY", "EVERY_4_WEEKS", "MONTHLY"] as const;
  const LABEL: Record<string, string> = {
    WEEKLY: "Weekly",
    BIWEEKLY: "Bi-weekly",
    EVERY_4_WEEKS: "Every 4 weeks",
    MONTHLY: "Monthly",
  };
  // Active at month end: started on/before it and not ended before it. Today's month also needs status ACTIVE
  // (pauses aren't dated, so past months count paused plans as active — noted below).
  const rows: Row[] = months.map((m) => {
    const end = monthEnd(m) > input.today ? input.today : monthEnd(m);
    const current = monthEnd(m) >= input.today;
    const row: Row = {
      month: new Intl.DateTimeFormat("en-CA", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${m}T00:00:00Z`)),
      plans: 0,
      mrr: 0,
    };
    for (const f of FREQ) row[f] = 0;
    for (const p of plans) {
      const start = p.startDate.toISOString().slice(0, 10);
      const ended = p.endDate ? p.endDate.toISOString().slice(0, 10) : null;
      if (start > end || (ended && ended < end) || (current && p.status !== "ACTIVE")) continue;
      const v = monthlyValue(p.priceCents, p.frequency);
      const f = FREQ.includes(p.frequency as (typeof FREQ)[number]) ? p.frequency : "MONTHLY";
      row[f] = num(row[f]) + v;
      row.mrr = num(row.mrr) + v;
      row.plans = num(row.plans) + 1;
    }
    return row;
  });
  const last = rows.at(-1);
  const first = rows[0];
  return {
    title: "Recurring revenue (MRR)",
    subtitle: `${rangeLabel(input.range)} · month-end MRR from recurring plans (before HST)`,
    kpis: [
      { label: "MRR now", value: last ? num(last.mrr) : 0, format: "cents" },
      { label: "Annual run rate", value: last ? num(last.mrr) * 12 : 0, format: "cents" },
      { label: "Active plans", value: last ? num(last.plans) : 0, format: "count" },
      {
        label: "Change over range",
        value: last && first ? num(last.mrr) - num(first.mrr) : 0,
        format: "cents",
      },
    ],
    chart: {
      kind: "stacked",
      x: "month",
      series: FREQ.map((f) => ({ key: f, label: LABEL[f]!, format: "cents" as const })),
      data: rows,
      yFormat: "cents",
    },
    table: {
      columns: [
        { key: "month", label: "Month", format: "text" },
        { key: "plans", label: "Plans", format: "count", align: "right" },
        ...FREQ.map((f) => ({
          key: f,
          label: LABEL[f]!,
          format: "cents" as const,
          align: "right" as const,
        })),
        { key: "mrr", label: "MRR", format: "cents", align: "right" },
      ],
      rows,
    },
    notes: [
      "MRR = plan price × visits per month (weekly 52/12, bi-weekly 26/12, every 4 weeks 13/12). Past months count plans by start and end dates; the current month counts active plans only.",
    ],
  } satisfies ReportResult;
});
