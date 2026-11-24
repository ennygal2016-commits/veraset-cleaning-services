/**
 * Staff utilisation = billable minutes (worked on billable, non-re-clean visits) ÷ paid minutes
 * (all worked minutes + travel when the person's pay rule pays travel). Labour cost % (finance only)
 * = estimated base pay ÷ net revenue of visits completed in the range. Actual vs estimated compares
 * worked labour minutes with estimatedMinutes × teamSize for completed visits.
 */
import "server-only";

import { Prisma } from "@prisma/client";

import { bps } from "@/lib/reports/format";
import { rangeLabel } from "@/lib/reports/range";
import type { ReportResult, Row } from "@/lib/reports/types";
import { db } from "@/server/db";
import { torontoMinuteToUtc } from "@/server/services/pricing-time";

import { addDays } from "@/lib/reports/range";
import { cachedReport, names, num, pgDate, teamStaffIds, type ReportInput } from "./context";

async function scopeStaff(input: ReportInput): Promise<string[] | null> {
  let ids: string[] | null = input.staffIds ?? null;
  if (input.filters.teamId) {
    const team = await teamStaffIds(input.filters.teamId);
    ids = ids ? ids.filter((x) => team.includes(x)) : team;
  }
  return ids;
}

const worked = (e: { clockInAt: Date; clockOutAt: Date | null; breakMinutes: number }) =>
  e.clockOutAt
    ? Math.max(
        0,
        Math.floor((e.clockOutAt.getTime() - e.clockInAt.getTime()) / 60_000) - e.breakMinutes,
      )
    : 0;

export const utilisationReport = cachedReport(
  "utilisation",
  async (input): Promise<ReportResult> => {
    const ids = await scopeStaff(input);
    const from = torontoMinuteToUtc(input.range.from, 0);
    const to = torontoMinuteToUtc(addDays(input.range.to, 1), 0);
    const entries = await db.timeEntry.findMany({
      where: {
        deletedAt: null,
        clockOutAt: { not: null },
        status: { not: "REJECTED" },
        clockInAt: { gte: from, lt: to },
        ...(ids ? { staffId: { in: ids } } : {}),
      },
      select: {
        staffId: true,
        jobId: true,
        clockInAt: true,
        clockOutAt: true,
        breakMinutes: true,
        travelMinutes: true,
        job: {
          select: {
            billable: true,
            isReclean: true,
            totalCents: true,
            taxCents: true,
            teamSize: true,
          },
        },
      },
    });
    const staff = await db.staff.findMany({
      where: { id: { in: [...new Set(entries.map((e) => e.staffId))] } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        preferredName: true,
        defaultPayRule: true,
        payRules: { where: { deletedAt: null }, orderBy: { effectiveFrom: "desc" } },
      },
    });
    const at = pgDate(input.range.to);
    const ruleOf = (s: (typeof staff)[number]) =>
      s.payRules.find((r) => r.effectiveFrom <= at && (!r.effectiveTo || r.effectiveTo >= at)) ??
      s.defaultPayRule;

    const rows: Row[] = [];
    let paidAll = 0,
      billAll = 0,
      costAll = 0;
    for (const s of staff) {
      const mine = entries.filter((e) => e.staffId === s.id);
      const rule = ruleOf(s);
      const travel = rule?.paidTravel === false ? 0 : mine.reduce((t, e) => t + e.travelMinutes, 0);
      const workedMin = mine.reduce((t, e) => t + worked(e), 0);
      const paid = workedMin + travel;
      const billable = mine
        .filter((e) => e.jobId && e.job?.billable && !e.job.isReclean)
        .reduce((t, e) => t + worked(e), 0);
      const jobs = new Set(mine.filter((e) => e.jobId).map((e) => e.jobId));
      let cost: number | null = null;
      if (rule?.type === "HOURLY" && rule.hourlyRateCents)
        cost = Math.round((rule.hourlyRateCents * paid) / 60);
      else if (rule?.type === "PER_JOB" && rule.perJobCents) cost = rule.perJobCents * jobs.size;
      else if (rule?.type === "PERCENT_OF_JOB" && rule.percentBps) {
        const seen = new Set<string>();
        cost = 0;
        for (const e of mine) {
          if (!e.jobId || !e.job || seen.has(e.jobId)) continue;
          seen.add(e.jobId);
          cost += Math.round(
            ((e.job.totalCents - e.job.taxCents) * rule.percentBps) /
              10_000 /
              Math.max(1, e.job.teamSize),
          );
        }
      }
      paidAll += paid;
      billAll += billable;
      costAll += cost ?? 0;
      rows.push({
        name: `${s.preferredName ?? s.firstName} ${s.lastName}`,
        visits: jobs.size,
        paid,
        billable,
        utilisation: bps(billable, paid),
        ...(input.financial ? { cost } : {}),
      });
    }
    rows.sort((a, b) => num(b.paid) - num(a.paid));

    // Net revenue of visits completed in the range (same staff scope when filtered)
    const revRows = await db.$queryRaw<{ net: bigint | null }[]>(Prisma.sql`
    SELECT sum(f.net_cents) AS net FROM report_job_facts f
    WHERE f.done AND NOT f.is_reclean AND f.service_day BETWEEN ${input.range.from}::date AND ${input.range.to}::date
    ${ids ? Prisma.sql`AND EXISTS (SELECT 1 FROM "Assignment" a WHERE a."jobId" = f.job_id AND a."staffId" IN (${ids.length ? Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`)) : Prisma.sql`NULL`}))` : Prisma.empty}`);
    const revenue = num(revRows[0]?.net);
    const kpis: ReportResult["kpis"] = [
      { label: "Paid hours", value: paidAll, format: "hours" },
      { label: "Billable hours", value: billAll, format: "hours" },
      { label: "Utilisation", value: bps(billAll, paidAll), format: "pct" },
      ...(input.financial
        ? [
            { label: "Est. labour cost", value: costAll, format: "cents" as const },
            {
              label: "Labour cost % of revenue",
              value: bps(costAll, revenue),
              format: "pct" as const,
              hint: `Revenue of completed visits: ${(revenue / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" })}`,
            },
          ]
        : []),
    ];
    return {
      title: "Staff utilisation & labour cost",
      subtitle: `${rangeLabel(input.range)} · closed time entries${input.filters.teamId ? " · one team" : ""}`,
      kpis,
      chart: {
        kind: "hbar",
        x: "name",
        series: [{ key: "utilisation", label: "Utilisation", format: "pct" }],
        data: rows.slice(0, 15),
        yFormat: "pct",
      },
      table: {
        columns: [
          { key: "name", label: "Cleaner", format: "text" },
          { key: "visits", label: "Visits", format: "count", align: "right" },
          { key: "paid", label: "Paid hours", format: "hours", align: "right" },
          { key: "billable", label: "Billable hours", format: "hours", align: "right" },
          { key: "utilisation", label: "Utilisation", format: "pct", align: "right" },
          ...(input.financial
            ? [
                {
                  key: "cost",
                  label: "Est. labour cost",
                  format: "cents" as const,
                  align: "right" as const,
                },
              ]
            : []),
        ],
        rows,
        totals: {
          name: "Total",
          visits: null,
          paid: paidAll,
          billable: billAll,
          utilisation: bps(billAll, paidAll),
          ...(input.financial ? { cost: costAll } : {}),
        },
      },
      notes: [
        "Paid hours include travel when the person's pay rule pays travel. Labour cost is base pay from pay rules (before overtime premiums, vacation pay and employer costs).",
      ],
    } satisfies ReportResult;
  },
);

export const jobHoursReport = cachedReport("job_hours", async (input): Promise<ReportResult> => {
  const ids = await scopeStaff(input);
  const rows = await db.$queryRaw<
    {
      job_id: string;
      number: number;
      service_id: string;
      service_day: Date;
      estimated: number;
      actual: number;
      crew: number;
    }[]
  >(Prisma.sql`
    SELECT f.job_id, f.number, f.service_id, f.service_day, (f.estimated_minutes * f.team_size) AS estimated, f.actual_minutes AS actual, f.crew
    FROM report_job_facts f
    WHERE f.done AND f.actual_minutes > 0 AND f.service_day BETWEEN ${input.range.from}::date AND ${input.range.to}::date
    ${input.filters.serviceId ? Prisma.sql`AND f.service_id = ${input.filters.serviceId}::uuid` : Prisma.empty}
    ${ids ? Prisma.sql`AND EXISTS (SELECT 1 FROM "Assignment" a WHERE a."jobId" = f.job_id AND a."staffId" IN (${ids.length ? Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`)) : Prisma.sql`NULL`}))` : Prisma.empty}
    ORDER BY f.service_day DESC`);
  const svc = await names(
    "service",
    rows.map((r) => r.service_id),
  );
  const jobs: Row[] = rows.map((r) => ({
    job: `J-${r.number}`,
    date: r.service_day.toISOString().slice(0, 10),
    service: svc.get(r.service_id) ?? "—",
    crew: num(r.crew),
    estimated: num(r.estimated),
    actual: num(r.actual),
    variance: num(r.actual) - num(r.estimated),
    variancePct: bps(num(r.actual) - num(r.estimated), num(r.estimated)),
  }));
  const est = jobs.reduce((s, j) => s + num(j.estimated), 0);
  const act = jobs.reduce((s, j) => s + num(j.actual), 0);
  const over = jobs.filter((j) => num(j.variancePct) > 1500).length;
  const bySvc = new Map<string, { estimated: number; actual: number; visits: number }>();
  for (const j of jobs) {
    const a = bySvc.get(String(j.service)) ?? { estimated: 0, actual: 0, visits: 0 };
    a.estimated += num(j.estimated);
    a.actual += num(j.actual);
    a.visits++;
    bySvc.set(String(j.service), a);
  }
  const svcRows: Row[] = [...bySvc.entries()].map(([service, a]) => ({
    service,
    visits: a.visits,
    estimated: a.estimated,
    actual: a.actual,
    variancePct: bps(a.actual - a.estimated, a.estimated),
  }));
  return {
    title: "Actual vs estimated hours",
    subtitle: `${rangeLabel(input.range)} · completed visits with time entries · labour hours (all crew)`,
    kpis: [
      { label: "Visits", value: jobs.length, format: "count" },
      { label: "Estimated", value: est, format: "hours" },
      { label: "Actual", value: act, format: "hours" },
      { label: "Variance", value: bps(act - est, est), format: "pct" },
      { label: "Over by > 15%", value: over, format: "count" },
    ],
    chart: {
      kind: "bar",
      x: "service",
      series: [
        { key: "estimated", label: "Estimated", format: "hours" },
        { key: "actual", label: "Actual", format: "hours" },
      ],
      data: svcRows,
      yFormat: "hours",
    },
    table: {
      columns: [
        { key: "job", label: "Visit", format: "text" },
        { key: "date", label: "Date", format: "text" },
        { key: "service", label: "Service", format: "text" },
        { key: "crew", label: "Crew", format: "count", align: "right" },
        { key: "estimated", label: "Estimated", format: "hours", align: "right" },
        { key: "actual", label: "Actual", format: "hours", align: "right" },
        { key: "variancePct", label: "Variance", format: "pct", align: "right" },
      ],
      rows: jobs.slice(0, 500),
      totals: {
        job: "Total",
        date: null,
        service: null,
        crew: null,
        estimated: est,
        actual: act,
        variancePct: bps(act - est, est),
      },
    },
    extra: {
      title: "By service",
      columns: [
        { key: "service", label: "Service", format: "text" },
        { key: "visits", label: "Visits", format: "count", align: "right" },
        { key: "estimated", label: "Estimated", format: "hours", align: "right" },
        { key: "actual", label: "Actual", format: "hours", align: "right" },
        { key: "variancePct", label: "Variance", format: "pct", align: "right" },
      ],
      rows: svcRows,
    },
  } satisfies ReportResult;
});
