/**
 * Report dispatcher + access control. Every report is gated by its registry permission
 * (reports.financial for money, reports.view for operations); utilisation shows labour cost only
 * to financial viewers. Team leads get teamKpis() for the teams they lead — nothing else.
 */
import "server-only";

import { cleanFilters, REPORT_BY_KEY } from "@/lib/reports/registry";
import { presetRange, resolveRange, type DateRange } from "@/lib/reports/range";
import type { ReportResult } from "@/lib/reports/types";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { torontoYmd } from "@/server/services/pricing-time";

import { qualityReport, retentionReport } from "./clients";
import type { ReportInput } from "./context";
import {
  hstReport,
  payrollReport,
  paymentsReport,
  receivablesReport,
  refundsReport,
} from "./finance";
import { leadsReport } from "./leads";
import { mrrReport, revenueReport } from "./revenue";
import { jobHoursReport, utilisationReport } from "./staff";

const RUNNERS: Record<string, (i: ReportInput) => Promise<ReportResult>> = {
  revenue: revenueReport,
  mrr: mrrReport,
  leads: leadsReport,
  utilisation: utilisationReport,
  job_hours: jobHoursReport,
  retention: retentionReport,
  quality: qualityReport,
  receivables: receivablesReport,
  payments: paymentsReport,
  refunds: refundsReport,
  hst: hstReport,
  payroll: payrollReport,
};

/** Default range per report when none is chosen. */
const DEFAULT_PRESET: Record<string, Parameters<typeof resolveRange>[2]> = {
  mrr: "last_12_months",
  retention: "last_12_months",
  hst: "last_quarter",
  payroll: "last_month",
};

export type RunArgs = {
  key: string;
  params: Record<string, string | undefined>;
  viewer: Pick<AuthUser, "permissions">;
  today?: string;
  range?: DateRange;
};
export type RunResult =
  | {
      ok: true;
      result: ReportResult;
      range: DateRange & { preset: string };
      filters: Record<string, string>;
    }
  | { ok: false; status: 403 | 404; error: string };

export async function runReport(a: RunArgs): Promise<RunResult> {
  const def = REPORT_BY_KEY.get(a.key);
  const runner = RUNNERS[a.key];
  if (!def || !runner) return { ok: false, status: 404, error: "Unknown report." };
  if (!can(a.viewer, def.permission))
    return { ok: false, status: 403, error: "You don't have access to this report." };
  const today = a.today ?? torontoYmd(new Date());
  const range = a.range
    ? { ...a.range, preset: "custom" }
    : resolveRange(
        { preset: a.params.preset, from: a.params.from, to: a.params.to },
        today,
        DEFAULT_PRESET[a.key] ?? "last_30_days",
      );
  const filters = cleanFilters(def, a.params);
  if (
    a.params.granularity &&
    !filters.granularity &&
    def.filters.some((f) => f.key === "granularity")
  )
    filters.granularity = "auto";
  const result = await runner({
    range: { from: range.from, to: range.to },
    filters,
    financial: can(a.viewer, "reports.financial"),
    today,
  });
  return { ok: true, result, range, filters };
}

/** Options for "dynamic" filters (teams, services, pay periods). */
export async function filterOptions() {
  const [teams, services, periods] = await Promise.all([
    db.team.findMany({
      where: { deletedAt: null, active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.service.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
    db.payPeriod.findMany({
      orderBy: { startDate: "desc" },
      take: 26,
      select: { id: true, startDate: true, endDate: true },
    }),
  ]);
  return {
    teamId: teams.map((t) => [t.id, t.name] as [string, string]),
    serviceId: services.map((s) => [s.id, s.name] as [string, string]),
    periodId: periods.map(
      (p) =>
        [
          p.id,
          `${p.startDate.toISOString().slice(0, 10)} – ${p.endDate.toISOString().slice(0, 10)}`,
        ] as [string, string],
    ),
  };
}

/**
 * Team lead KPIs (staff app): utilisation, actual vs estimated and quality for the people in the
 * teams this user leads. No money, no other teams. Null when they lead no team.
 */
export async function teamKpis(userId: string, opts: { preset?: string; today?: string } = {}) {
  const me = await db.staff.findUnique({
    where: { userId },
    select: {
      teams: {
        where: { isLead: true },
        select: {
          team: { select: { id: true, name: true, members: { select: { staffId: true } } } },
        },
      },
    },
  });
  const teams = me?.teams.map((t) => t.team) ?? [];
  if (!teams.length) return null;
  const staffIds = [...new Set(teams.flatMap((t) => t.members.map((m) => m.staffId)))];
  const today = opts.today ?? torontoYmd(new Date());
  const preset =
    opts.preset === "last_month" || opts.preset === "this_month" ? opts.preset : "last_30_days";
  const range = presetRange(preset, today);
  const input: ReportInput = { range, filters: {}, financial: false, staffIds, today };
  const [utilisation, hours] = await Promise.all([utilisationReport(input), jobHoursReport(input)]);
  const ratings = await db.job.aggregate({
    where: {
      deletedAt: null,
      rating: { not: null },
      serviceDate: {
        gte: new Date(`${range.from}T00:00:00Z`),
        lte: new Date(`${range.to}T00:00:00Z`),
      },
      assignments: { some: { staffId: { in: staffIds }, draft: null } },
    },
    _avg: { rating: true },
    _count: true,
  });
  const recleans = await db.job.count({
    where: {
      deletedAt: null,
      isReclean: true,
      serviceDate: {
        gte: new Date(`${range.from}T00:00:00Z`),
        lte: new Date(`${range.to}T00:00:00Z`),
      },
      recleanOf: { assignments: { some: { staffId: { in: staffIds } } } },
    },
  });
  return {
    teams: teams.map((t) => t.name),
    range,
    preset,
    utilisation,
    hours,
    rating: { avg: ratings._avg.rating, count: ratings._count },
    recleans,
  };
}
