/**
 * Admin dashboard data. getDashboard() is cached for 60 s (unstable_cache, tag "dashboard") and
 * returns plain JSON (ISO strings — the cache serialises). Live job statuses come from the
 * uncached liveJobStatuses(), polled every 30 s by the today's-jobs table.
 */
import "server-only";

import { unstable_cache } from "next/cache";

import { KEY_OVERDUE_HOURS } from "@/lib/inventory";

import { db } from "@/server/db";

import { lastWeeks, pctDelta, periodFor, type RangeKind } from "./dashboard-periods";
import { addDaysYmd, formatWindow, torontoYmd } from "./pricing-time";

export const DASHBOARD_TAG = "dashboard";

export type Kpi = {
  key: "revenue" | "jobs" | "leads" | "rating";
  label: string;
  value: number;
  previous: number;
  delta: number | null;
  format: "cents" | "count" | "rating";
  hint?: string;
};
export type AttentionItem = {
  kind: "late" | "unassigned" | "overdue" | "documents" | "stock" | "keys" | "sla" | "leadSla";
  title: string;
  detail: string;
  href: string;
  severity: "high" | "medium";
};
export type TodayJob = {
  id: string;
  number: number;
  client: string;
  address: string;
  service: string;
  window: string;
  windowStart: string;
  team: string[];
  status: string;
  late: boolean;
  href: string;
};

const ON_SITE_STATUSES = ["IN_PROGRESS", "COMPLETED", "INVOICED", "PAID", "CANCELLED", "NO_ACCESS"];

async function lateMinutes() {
  const v = (await db.setting.findUnique({ where: { key: "booking" } }))?.value as {
    lateCheckInMinutes?: number;
  } | null;
  return typeof v?.lateCheckInMinutes === "number" ? v.lateCheckInMinutes : 15;
}

/** "Late" is derived: past the window start + grace and nobody has checked in. */
export function isLate(
  job: { status: string; windowStart: Date; checkedInAt: Date | null },
  now: Date,
  graceMinutes: number,
) {
  return (
    !job.checkedInAt &&
    !ON_SITE_STATUSES.includes(job.status) &&
    now.getTime() > job.windowStart.getTime() + graceMinutes * 60_000
  );
}

async function load(range: RangeKind, nowIso: string) {
  const now = new Date(nowIso);
  const p = periodFor(range, now);
  const today = torontoYmd(now);
  const serviceDay = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
  const grace = await lateMinutes();

  const sumPayments = (gte: Date, lt: Date) =>
    db.payment
      .aggregate({
        _sum: { amountCents: true },
        where: {
          status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED"] },
          isTip: false,
          receivedAt: { gte, lt },
        },
      })
      .then((r) => r._sum.amountCents ?? 0);
  const countJobs = (gte: Date, lt: Date) =>
    db.job.count({
      where: {
        deletedAt: null,
        status: { notIn: ["CANCELLED", "DRAFT"] },
        windowStart: { gte, lt },
      },
    });
  const countLeads = (gte: Date, lt: Date) =>
    db.lead.count({ where: { deletedAt: null, createdAt: { gte, lt } } });
  const rating = (gte: Date, lt: Date) =>
    db.job.aggregate({
      _avg: { rating: true },
      _count: { rating: true },
      where: { ratedAt: { gte, lt }, rating: { not: null } },
    });

  const weeks = lastWeeks(now, 8);
  const [
    rev,
    revPrev,
    jobs,
    jobsPrev,
    leads,
    leadsPrev,
    rate,
    ratePrev,
    weekly,
    todays,
    unassigned,
    overdue,
    docs,
    stock,
    sla,
    funnel,
    leadSla,
  ] = await Promise.all([
    sumPayments(p.start, p.end),
    sumPayments(p.prevStart, p.prevEnd),
    countJobs(p.start, range === "today" ? p.end : new Date(p.end.getTime() + 1)),
    countJobs(p.prevStart, p.prevEnd),
    countLeads(p.start, p.end),
    countLeads(p.prevStart, p.prevEnd),
    rating(p.start, p.end),
    rating(p.prevStart, p.prevEnd),
    Promise.all(weeks.map((w) => sumPayments(w.start, w.end))),
    db.job.findMany({
      where: { deletedAt: null, serviceDate: serviceDay(today), status: { not: "DRAFT" } },
      orderBy: { windowStart: "asc" },
      select: {
        id: true,
        number: true,
        status: true,
        windowStart: true,
        windowEnd: true,
        checkedInAt: true,
        client: { select: { displayName: true } },
        property: { select: { line1: true, city: true } },
        service: { select: { name: true } },
        assignments: {
          where: { status: { not: "DECLINED" } },
          select: { staff: { select: { firstName: true, preferredName: true } } },
        },
      },
    }),
    db.job.findMany({
      where: {
        deletedAt: null,
        status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] },
        serviceDate: { gte: serviceDay(today), lte: serviceDay(addDaysYmd(today, 7)) },
        assignments: { none: { status: { not: "DECLINED" } } },
      },
      orderBy: { windowStart: "asc" },
      take: 20,
      select: {
        id: true,
        number: true,
        windowStart: true,
        client: { select: { displayName: true } },
      },
    }),
    db.invoice.findMany({
      where: {
        deletedAt: null,
        OR: [
          { status: "OVERDUE" },
          { status: { in: ["SENT", "PARTIAL"] }, dueDate: { lt: serviceDay(today) } },
        ],
      },
      orderBy: { dueDate: "asc" },
      take: 20,
      select: {
        id: true,
        number: true,
        dueDate: true,
        totalCents: true,
        amountPaidCents: true,
        creditedCents: true,
        client: { select: { displayName: true } },
      },
    }),
    db.staffDocument.findMany({
      where: {
        deletedAt: null,
        expiresOn: { lte: serviceDay(addDaysYmd(today, 30)) },
        staff: { status: { in: ["ACTIVE", "ONBOARDING"] }, deletedAt: null },
      },
      orderBy: { expiresOn: "asc" },
      take: 20,
      select: {
        id: true,
        name: true,
        expiresOn: true,
        staff: { select: { id: true, firstName: true, lastName: true } },
      },
    }),
    // Warehouse + office stock only: supplies already in vans are in use (same rule as Inventory).
    db.inventoryItem.findMany({
      where: { active: true, deletedAt: null, reorderPoint: { gt: 0 } },
      select: {
        id: true,
        name: true,
        reorderPoint: true,
        unit: true,
        levels: {
          where: { location: { type: { not: "VAN" }, active: true } },
          select: { quantity: true },
        },
      },
    }),
    db.ticket.findMany({
      where: {
        deletedAt: null,
        status: { in: ["OPEN", "PENDING", "IN_PROGRESS"] },
        slaDueAt: { lt: now },
      },
      orderBy: { slaDueAt: "asc" },
      take: 20,
      select: { id: true, number: true, subject: true, slaDueAt: true },
    }),
    db.lead.groupBy({
      by: ["status"],
      where: { deletedAt: null, createdAt: { gte: new Date(now.getTime() - 90 * 86_400_000) } },
      _count: true,
    }),
    // Sales leads past the first-response SLA with no call/email/SMS yet
    db.lead.findMany({
      where: {
        deletedAt: null,
        pipeline: "SALES",
        status: "NEW",
        firstRespondedAt: null,
        slaDueAt: { lt: now },
      },
      orderBy: { slaDueAt: "asc" },
      take: 20,
      select: {
        id: true,
        number: true,
        firstName: true,
        lastName: true,
        companyName: true,
        slaDueAt: true,
      },
    }),
  ]);

  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short", day: "numeric" }).format(d);
  const hoursAgo = (d: Date) => Math.max(1, Math.round((now.getTime() - d.getTime()) / 3_600_000));
  const todayJobs: TodayJob[] = todays.map((j) => ({
    id: j.id,
    number: j.number,
    client: j.client.displayName,
    address: `${j.property.line1}, ${j.property.city}`,
    service: j.service.name,
    window: formatWindow(j.windowStart, j.windowEnd),
    windowStart: j.windowStart.toISOString(),
    team: j.assignments.map((a) => a.staff.preferredName ?? a.staff.firstName),
    status: j.status,
    late: isLate(j, now, grace),
    href: `/admin/jobs/${j.id}`,
  }));

  // Client keys signed out more than 24 h ago (lib/inventory KEY_OVERDUE_HOURS).
  const keysOut = await db.keyRecord.findMany({
    where: {
      deletedAt: null,
      status: "CHECKED_OUT",
      checkedOutAt: { lt: new Date(now.getTime() - KEY_OVERDUE_HOURS * 3_600_000) },
    },
    orderBy: { checkedOutAt: "asc" },
    take: 20,
    select: {
      id: true,
      tag: true,
      checkedOutAt: true,
      holder: { select: { firstName: true, lastName: true } },
    },
  });
  const lowStock = stock
    .map((i) => ({ ...i, onHand: i.levels.reduce((s, l) => s + l.quantity, 0) }))
    .filter((i) => i.onHand <= i.reorderPoint);
  const attention: AttentionItem[] = [
    ...todays
      .filter((j) => isLate(j, now, grace))
      .map((j) => ({
        kind: "late" as const,
        severity: "high" as const,
        title: `Late check-in · J-${j.number}`,
        detail: `${j.client.displayName} — window started ${Math.round((now.getTime() - j.windowStart.getTime()) / 60_000)} min ago, no check-in`,
        href: `/admin/jobs/${j.id}`,
      })),
    ...unassigned.map((j) => ({
      kind: "unassigned" as const,
      severity: (torontoYmd(j.windowStart) <= addDaysYmd(today, 1) ? "high" : "medium") as
        "high" | "medium",
      title: `Unassigned · J-${j.number}`,
      detail: `${j.client.displayName} — ${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", weekday: "short", month: "short", day: "numeric" }).format(j.windowStart)}, ${formatWindow(j.windowStart, new Date(j.windowStart.getTime() + 7_200_000))}`,
      href: `/admin/schedule?date=${torontoYmd(j.windowStart)}&job=${j.id}`,
    })),
    ...overdue.map((i) => ({
      kind: "overdue" as const,
      severity: "medium" as const,
      title: `Overdue invoice · ${i.number}`,
      detail: `${i.client.displayName} — $${((i.totalCents - i.amountPaidCents - i.creditedCents) / 100).toFixed(2)} due ${day(i.dueDate)}`,
      href: `/admin/invoices/${i.id}`,
    })),
    ...docs.map((d) => ({
      kind: "documents" as const,
      severity: (d.expiresOn! < new Date(`${today}T00:00:00Z`) ? "high" : "medium") as
        "high" | "medium",
      title: `${d.expiresOn! < new Date(`${today}T00:00:00Z`) ? "Expired" : "Expiring"} document · ${d.staff.firstName} ${d.staff.lastName}`,
      detail: `${d.name} — ${d.expiresOn! < new Date(`${today}T00:00:00Z`) ? "expired" : "expires"} ${day(d.expiresOn!)}`,
      href: `/admin/staff/${d.staff.id}#documents`,
    })),
    ...keysOut.map((k) => ({
      kind: "keys" as const,
      severity: "high" as const,
      title: `Key ${k.tag} out ${hoursAgo(k.checkedOutAt!)} h`,
      detail: k.holder ? `With ${k.holder.firstName} ${k.holder.lastName}` : "Holder unknown",
      href: `/admin/inventory/keys/${k.id}`,
    })),
    ...lowStock.map((i) => ({
      kind: "stock" as const,
      severity: (i.onHand === 0 ? "high" : "medium") as "high" | "medium",
      title: `Low stock · ${i.name}`,
      detail: `${i.onHand} ${i.unit}${i.onHand === 1 ? "" : "s"} in stock (reorder at ${i.reorderPoint})`,
      href: `/admin/inventory/${i.id}`,
    })),
    ...sla.map((t) => ({
      kind: "sla" as const,
      severity: "high" as const,
      title: `Past SLA · T-${t.number}`,
      detail: `${t.subject} — due ${hoursAgo(t.slaDueAt!)} h ago`,
      href: `/admin/support/${t.id}`,
    })),
    ...leadSla.map((l) => ({
      kind: "leadSla" as const,
      severity: "high" as const,
      title: `Lead not contacted · L-${l.number}`,
      detail: `${l.companyName ?? [l.firstName, l.lastName].filter(Boolean).join(" ")} — response was due ${hoursAgo(l.slaDueAt!)} h ago`,
      href: `/admin/leads/${l.id}`,
    })),
  ];

  const count = (statuses: string[]) =>
    funnel.filter((f) => statuses.includes(f.status)).reduce((s, f) => s + f._count, 0);
  const kpis: Kpi[] = [
    {
      key: "revenue",
      label: "Revenue collected",
      value: rev,
      previous: revPrev,
      delta: pctDelta(rev, revPrev),
      format: "cents",
    },
    {
      key: "jobs",
      label: "Jobs",
      value: jobs,
      previous: jobsPrev,
      delta: pctDelta(jobs, jobsPrev),
      format: "count",
    },
    {
      key: "leads",
      label: "New leads",
      value: leads,
      previous: leadsPrev,
      delta: pctDelta(leads, leadsPrev),
      format: "count",
    },
    {
      key: "rating",
      label: "Average rating",
      value: Math.round((rate._avg.rating ?? 0) * 10) / 10,
      previous: Math.round((ratePrev._avg.rating ?? 0) * 10) / 10,
      delta:
        rate._avg.rating && ratePrev._avg.rating
          ? Math.round((rate._avg.rating - ratePrev._avg.rating) * 10) / 10
          : null,
      format: "rating",
      hint: rate._count.rating
        ? `${rate._count.rating} rating${rate._count.rating === 1 ? "" : "s"}`
        : "No ratings yet",
    },
  ];

  return {
    generatedAt: now.toISOString(),
    range,
    jobsToday: todays.filter((j) => j.status !== "CANCELLED").length,
    kpis,
    todayJobs,
    attention,
    revenueWeeks: weeks.map((w, i) => ({ label: w.label, cents: weekly[i]! })),
    funnel: [
      {
        stage: "New leads",
        count: count(["NEW", "CONTACTED", "WALKTHROUGH_BOOKED", "QUOTE_SENT", "WON", "LOST"]),
      },
      {
        stage: "Contacted",
        count: count(["CONTACTED", "WALKTHROUGH_BOOKED", "QUOTE_SENT", "WON"]),
      },
      { stage: "Quote sent", count: count(["QUOTE_SENT", "WON"]) },
      { stage: "Won", count: count(["WON"]) },
    ],
  };
}

export type DashboardData = Awaited<ReturnType<typeof load>>;

/** The uncached loader (cache-miss cost) — used by scripts/perf-admin.ts. */
export const loadDashboardUncached = (range: RangeKind, now = new Date()) =>
  load(range, new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString());

/** Cached per range for 60 s; the minute key keeps "late" and "today" honest across midnight. */
export function getDashboard(range: RangeKind, now = new Date()): Promise<DashboardData> {
  const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString();
  return unstable_cache(() => load(range, minute), ["admin-dashboard", range, minute], {
    revalidate: 60,
    tags: [DASHBOARD_TAG],
  })();
}

/** Uncached live statuses for today's table (30 s polling). */
export async function liveJobStatuses(now = new Date()) {
  const grace = await lateMinutes();
  const jobs = await db.job.findMany({
    where: {
      deletedAt: null,
      serviceDate: new Date(`${torontoYmd(now)}T00:00:00Z`),
      status: { not: "DRAFT" },
    },
    select: { id: true, status: true, windowStart: true, checkedInAt: true },
  });
  return jobs.map((j) => ({ id: j.id, status: j.status, late: isLate(j, now, grace) }));
}
