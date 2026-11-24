/**
 * Retention cohorts (from the materialised view report_client_months: a client's cohort is the month
 * of their first completed visit; retention at month k = share of the cohort with a visit in month k),
 * recurring-plan churn by month, and quality over time (average rating, complaints, re-clean rate).
 */
import "server-only";

import { Prisma } from "@prisma/client";

import { bps } from "@/lib/reports/format";
import { addDays, bucketOf, buckets, monthEnd, monthsIn, rangeLabel } from "@/lib/reports/range";
import type { ReportResult, Row } from "@/lib/reports/types";
import { db } from "@/server/db";
import { torontoMinuteToUtc } from "@/server/services/pricing-time";

import { cachedReport, granularityOf, num } from "./context";

const OFFSETS = 12;
const label = (m: string) =>
  new Intl.DateTimeFormat("en-CA", { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${m}T00:00:00Z`),
  );
const addMonths = (m: string, k: number) => {
  const d = new Date(`${m}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + k);
  return d.toISOString().slice(0, 10);
};

/** Refresh the heavy materialised view (nightly worker + "Refresh data" button). */
export async function refreshReportViews() {
  await db.$executeRawUnsafe("REFRESH MATERIALIZED VIEW CONCURRENTLY report_client_months");
  const at = new Date().toISOString();
  await db.setting.upsert({
    where: { key: "reports.refreshedAt" },
    update: { value: { at } },
    create: {
      key: "reports.refreshedAt",
      value: { at },
      description: "Last refresh of report materialised views",
    },
  });
  return at;
}

export const retentionReport = cachedReport("retention", async (input): Promise<ReportResult> => {
  const rows = await db.$queryRaw<{ client_id: string; month: Date }[]>(
    Prisma.sql`SELECT client_id, month FROM report_client_months`,
  );
  const byClient = new Map<string, Set<string>>();
  for (const r of rows) {
    const m = r.month.toISOString().slice(0, 10);
    byClient.set(r.client_id, (byClient.get(r.client_id) ?? new Set()).add(m));
  }
  const cohortMonths = monthsIn(input.range);
  const thisMonth = `${input.today.slice(0, 7)}-01`;
  const cohorts = new Map<string, Set<string>[]>(); // cohort → clients' month sets
  for (const months of byClient.values()) {
    const first = [...months].sort()[0]!;
    if (cohortMonths.includes(first)) cohorts.set(first, [...(cohorts.get(first) ?? []), months]);
  }
  const table: Row[] = [];
  const curve = Array.from({ length: OFFSETS }, () => ({ active: 0, base: 0 }));
  for (const c of cohortMonths) {
    const members = cohorts.get(c) ?? [];
    const row: Row = { cohort: label(c), clients: members.length };
    for (let k = 0; k < OFFSETS; k++) {
      const m = addMonths(c, k);
      if (m > thisMonth || !members.length) {
        row[`m${k}`] = null;
        continue;
      }
      const active = members.filter((s) => s.has(m)).length;
      row[`m${k}`] = bps(active, members.length);
      if (m < thisMonth || k === 0) {
        curve[k]!.active += active;
        curve[k]!.base += members.length;
      }
    }
    table.push(row);
  }
  const curveRows: Row[] = curve
    .map((c, k) => ({ month: `Month ${k}`, retained: bps(c.active, c.base) }))
    .filter((r) => r.retained !== null);

  // Plan churn by month: plans ended in the month ÷ plans active at its start
  const plans = await db.recurringPlan.findMany({
    where: { deletedAt: null },
    select: { startDate: true, endDate: true },
  });
  const churn: Row[] = cohortMonths.map((m) => {
    const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    const activeAtStart = plans.filter(
      (p) => ymd(p.startDate)! < m && (!p.endDate || ymd(p.endDate)! >= m),
    ).length;
    const ended = plans.filter(
      (p) => p.endDate && ymd(p.endDate)! >= m && ymd(p.endDate)! <= monthEnd(m),
    ).length;
    return { month: label(m), active: activeAtStart, ended, churn: bps(ended, activeAtStart) };
  });
  const refreshed = (await db.setting.findUnique({ where: { key: "reports.refreshedAt" } }))
    ?.value as { at?: string } | null;
  const m1 = curveRows.find((r) => r.month === "Month 1")?.retained ?? null;
  const m3 = curveRows.find((r) => r.month === "Month 3")?.retained ?? null;
  return {
    title: "Retention & churn cohorts",
    subtitle: `Cohorts of first cleans ${rangeLabel(input.range)} · data refreshed ${refreshed?.at ? new Date(refreshed.at).toLocaleString("en-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" }) : "at migration"}`,
    kpis: [
      {
        label: "New clients (cohorts)",
        value: [...cohorts.values()].reduce((s, c) => s + c.length, 0),
        format: "count",
      },
      { label: "Retained after 1 month", value: m1 as number | null, format: "pct" },
      { label: "Retained after 3 months", value: m3 as number | null, format: "pct" },
      {
        label: "Plan churn (range)",
        value: bps(
          churn.reduce((s, r) => s + num(r.ended), 0),
          Math.max(1, num(churn[0]?.active)),
        ),
        format: "pct",
      },
    ],
    chart: {
      kind: "line",
      x: "month",
      series: [{ key: "retained", label: "Clients still booking", format: "pct" }],
      data: curveRows,
      yFormat: "pct",
    },
    table: {
      columns: [
        { key: "cohort", label: "First clean", format: "text" },
        { key: "clients", label: "Clients", format: "count", align: "right" },
        ...Array.from({ length: OFFSETS }, (_, k) => ({
          key: `m${k}`,
          label: `M${k}`,
          format: "pct" as const,
          align: "right" as const,
        })),
      ],
      rows: table,
    },
    extra: {
      title: "Recurring plan churn",
      columns: [
        { key: "month", label: "Month", format: "text" },
        { key: "active", label: "Active at start", format: "count", align: "right" },
        { key: "ended", label: "Ended", format: "count", align: "right" },
        { key: "churn", label: "Churn", format: "pct", align: "right" },
      ],
      rows: churn,
    },
    notes: [
      "M0 is the month of the first completed clean (always 100%). Cohort data comes from a nightly snapshot; use Refresh data for up-to-the-minute figures.",
    ],
  } satisfies ReportResult;
});

export const qualityReport = cachedReport("quality", async (input): Promise<ReportResult> => {
  const g = granularityOf(input);
  const from = input.range.from;
  const to = input.range.to;
  const [facts, rated, tickets] = await Promise.all([
    db.$queryRaw<{ service_day: Date; is_reclean: boolean }[]>(
      Prisma.sql`SELECT service_day, is_reclean FROM report_job_facts WHERE done AND service_day BETWEEN ${from}::date AND ${to}::date`,
    ),
    db.$queryRaw<{ rated_day: Date; rating: number }[]>(
      Prisma.sql`SELECT rated_day, rating FROM report_job_facts WHERE rating IS NOT NULL AND rated_day BETWEEN ${from}::date AND ${to}::date`,
    ),
    db.ticket.findMany({
      where: {
        type: "COMPLAINT",
        createdAt: {
          gte: torontoMinuteToUtc(input.range.from, 0),
          lt: torontoMinuteToUtc(addDays(input.range.to, 1), 0),
        },
      },
      select: { createdAt: true },
    }),
  ]);
  const map = new Map(
    buckets(input.range, g).map((b) => [
      b.key,
      { period: b.label, visits: 0, recleans: 0, ratings: 0, sum: 0, complaints: 0 },
    ]),
  );
  const day = (d: Date) => d.toISOString().slice(0, 10);
  for (const f of facts) {
    const r = map.get(bucketOf(day(f.service_day), g));
    if (!r) continue;
    if (f.is_reclean) r.recleans++;
    else r.visits++;
  }
  for (const x of rated) {
    const r = map.get(bucketOf(day(x.rated_day), g));
    if (!r) continue;
    r.ratings++;
    r.sum += num(x.rating);
  }
  const tday = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);
  for (const t of tickets) {
    const r = map.get(bucketOf(tday(t.createdAt), g));
    if (r) r.complaints++;
  }
  const rows: Row[] = [...map.values()].map((r) => ({
    period: r.period,
    visits: r.visits,
    ratings: r.ratings,
    avgRating: r.ratings ? Math.round((r.sum / r.ratings) * 100) / 100 : null,
    complaints: r.complaints,
    recleans: r.recleans,
    recleanRate: bps(r.recleans, r.visits),
  }));
  const tot = [...map.values()].reduce(
    (a, r) => ({
      visits: a.visits + r.visits,
      recleans: a.recleans + r.recleans,
      ratings: a.ratings + r.ratings,
      sum: a.sum + r.sum,
      complaints: a.complaints + r.complaints,
    }),
    { visits: 0, recleans: 0, ratings: 0, sum: 0, complaints: 0 },
  );
  const avg = tot.ratings ? Math.round((tot.sum / tot.ratings) * 100) / 100 : null;
  return {
    title: "Ratings, complaints & re-cleans",
    subtitle: rangeLabel(input.range),
    kpis: [
      { label: "Average rating", value: avg, format: "decimal", hint: `${tot.ratings} ratings` },
      { label: "Completed visits", value: tot.visits, format: "count" },
      { label: "Complaints", value: tot.complaints, format: "count" },
      {
        label: "Re-clean rate",
        value: bps(tot.recleans, tot.visits),
        format: "pct",
        hint: `${tot.recleans} re-cleans`,
      },
    ],
    chart: {
      kind: "line",
      x: "period",
      series: [{ key: "avgRating", label: "Average rating", format: "decimal" }],
      data: rows,
      yFormat: "decimal",
    },
    table: {
      columns: [
        { key: "period", label: "Period", format: "text" },
        { key: "visits", label: "Visits", format: "count", align: "right" },
        { key: "ratings", label: "Ratings", format: "count", align: "right" },
        { key: "avgRating", label: "Avg rating", format: "decimal", align: "right" },
        { key: "complaints", label: "Complaints", format: "count", align: "right" },
        { key: "recleans", label: "Re-cleans", format: "count", align: "right" },
        { key: "recleanRate", label: "Re-clean rate", format: "pct", align: "right" },
      ],
      rows,
      totals: {
        period: "Total",
        visits: tot.visits,
        ratings: tot.ratings,
        avgRating: avg,
        complaints: tot.complaints,
        recleans: tot.recleans,
        recleanRate: bps(tot.recleans, tot.visits),
      },
    },
    notes: [
      "Re-clean rate = re-clean visits ÷ completed (non-re-clean) visits in the same period. Complaints are support tickets of type Complaint.",
    ],
  } satisfies ReportResult;
});
