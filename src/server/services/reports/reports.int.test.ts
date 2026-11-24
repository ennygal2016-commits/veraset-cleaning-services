/**
 * Every report's totals against a hand-built fixture in January–March 2019 (no seed data lives
 * there, so each figure below is worked out by hand in the comments). Also: the revenue report
 * equals the Prisma sum of PAID invoices for the range, finance-only access, labour cost hidden
 * from non-financial viewers, team-lead scoping, and a scheduled report emailed once per slot.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS, type Permission } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { OUTBOX_DIR } from "@/server/integrations/email";

import { refreshReportViews } from "./clients";
import { runReport } from "./index";
import { runDueSchedules, saveSchedule } from "./schedules";

const tag = `rpt${Date.now()}`;
const TODAY = "2019-04-15";
const MARCH = { from: "2019-03-01", to: "2019-03-31" };
const owner = { permissions: new Set<Permission>(ROLE_PERMISSIONS.OWNER) };
const finance = { permissions: new Set<Permission>(ROLE_PERMISSIONS.FINANCE) };
const office = {
  permissions: new Set<Permission>(
    ROLE_PERMISSIONS.OFFICE_MANAGER.filter((p) => p !== "reports.financial"),
  ),
};
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const at = (s: string, hhmm: string) => new Date(`${s}T${hhmm}:00-05:00`); // EST in March 2019 before the 10th; fine for in-day instants

const ids = {
  clients: [] as string[],
  users: [] as string[],
  staff: [] as string[],
  invoices: [] as string[],
  jobs: [] as string[],
  leads: [] as string[],
  plans: [] as string[],
  periods: [] as string[],
  schedules: [] as string[],
  tickets: [] as string[],
};
let svcX: string, svcY: string, ownerUserId: string;

async function client(n: number) {
  const c = await db.client.create({
    data: {
      displayName: `Report ${tag} ${n}`,
      email: `c${n}.${tag}@example.com`,
      properties: {
        create: { line1: `${n} ${tag} St`, city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
      },
    },
    include: { properties: true },
  });
  ids.clients.push(c.id);
  return c;
}
async function job(
  c: Awaited<ReturnType<typeof client>>,
  day: string,
  o: {
    est: number;
    team: number;
    total: number;
    tax: number;
    status?: "COMPLETED" | "PAID";
    rating?: number;
    ratedAt?: Date;
    reclean?: boolean;
  },
) {
  const j = await db.job.create({
    data: {
      clientId: c.id,
      propertyId: c.properties[0]!.id,
      serviceId: svcX,
      status: o.status ?? "COMPLETED",
      serviceDate: d(day),
      windowStart: at(day, "09:00"),
      windowEnd: at(day, "11:00"),
      estimatedMinutes: o.est,
      teamSize: o.team,
      subtotalCents: o.total - o.tax,
      taxCents: o.tax,
      totalCents: o.total,
      pricingSnapshot: {},
      rating: o.rating ?? null,
      ratedAt: o.ratedAt ?? null,
      isReclean: o.reclean ?? false,
      billable: !o.reclean,
    },
  });
  ids.jobs.push(j.id);
  return j;
}

beforeAll(async () => {
  ownerUserId = (
    await db.user.findFirstOrThrow({
      where: { roles: { some: { role: { key: "OWNER" } } } },
      select: { id: true },
    })
  ).id;
  [svcX, svcY] = (
    await db.service.findMany({
      where: { deletedAt: null },
      orderBy: { sortOrder: "asc" },
      take: 2,
      select: { id: true },
    })
  ).map((s) => s.id) as [string, string];
  const [c1, c2, c3, c4] = [await client(1), await client(2), await client(3), await client(4)];

  // ── Invoices (March 2019) ──
  // A: issued Mar 1, PAID Mar 5: lines X 15000 + X 5000 = 20000 − 2000 discount = 18000 net, HST 2340, total 20340
  // B: issued Mar 15, PAID Mar 20: line Y 10000 net, HST 1300, total 11300
  // C: issued Mar 25 (due Mar 25), SENT: line Y 5000, HST 650, total 5650 — 21 days overdue on Apr 15
  const mk = async (
    n: string,
    cId: string,
    issue: string,
    o: {
      status: "PAID" | "SENT";
      paid?: string;
      lines: [string, number][];
      discount?: number;
      tax: number;
    },
  ) => {
    const sub = o.lines.reduce((s, l) => s + l[1], 0);
    const inv = await db.invoice.create({
      data: {
        number: `${tag}-${n}`,
        clientId: cId,
        status: o.status,
        issueDate: d(issue),
        dueDate: d(issue),
        subtotalCents: sub,
        discountCents: o.discount ?? 0,
        taxCents: o.tax,
        totalCents: sub - (o.discount ?? 0) + o.tax,
        amountPaidCents: o.status === "PAID" ? sub - (o.discount ?? 0) + o.tax : 0,
        paidAt: o.paid ? at(o.paid, "12:00") : null,
        lines: {
          create: o.lines.map(([serviceId, cents], i) => ({
            description: `Line ${i}`,
            unitPriceCents: cents,
            totalCents: cents,
            serviceId,
            sortOrder: i,
          })),
        },
      },
    });
    ids.invoices.push(inv.id);
    return inv;
  };
  const A = await mk("A", c1.id, "2019-03-01", {
    status: "PAID",
    paid: "2019-03-05",
    lines: [
      [svcX, 15000],
      [svcX, 5000],
    ],
    discount: 2000,
    tax: 2340,
  });
  const B = await mk("B", c2.id, "2019-03-15", {
    status: "PAID",
    paid: "2019-03-20",
    lines: [[svcY, 10000]],
    tax: 1300,
  });
  await mk("C", c3.id, "2019-03-25", { status: "SENT", lines: [[svcY, 5000]], tax: 650 });

  // Payments: card 20340 (Mar 5), e-Transfer 11300 (Mar 20) → 31640. Refund 1000 on the card (Mar 22).
  const pA = await db.payment.create({
    data: {
      clientId: c1.id,
      invoiceId: A.id,
      amountCents: 20340,
      method: "CARD",
      status: "SUCCEEDED",
      receivedAt: at("2019-03-05", "12:00"),
    },
  });
  await db.payment.create({
    data: {
      clientId: c2.id,
      invoiceId: B.id,
      amountCents: 11300,
      method: "INTERAC",
      status: "SUCCEEDED",
      receivedAt: at("2019-03-20", "12:00"),
    },
  });
  await db.refund.create({
    data: {
      paymentId: pA.id,
      amountCents: 1000,
      status: "SUCCEEDED",
      reason: "Goodwill",
      refundedAt: at("2019-03-22", "12:00"),
    },
  });
  // Credit note Mar 22: 885 + 115 HST
  await db.creditNote.create({
    data: {
      number: `${tag}-CN`,
      clientId: c1.id,
      amountCents: 885,
      taxCents: 115,
      status: "ISSUED",
      reason: "Goodwill",
      createdAt: at("2019-03-22", "12:00"),
    },
  });

  // ── Jobs ── J1 (Mar 5, est 90×2 = 180, net 10000, 5★), J2 (Mar 6, est 60×1 = 60, net 5000, 3★), a re-clean (Mar 7)
  const j1 = await job(c4, "2019-03-05", {
    est: 90,
    team: 2,
    total: 11300,
    tax: 1300,
    rating: 5,
    ratedAt: at("2019-03-06", "10:00"),
  });
  const j2 = await job(c4, "2019-03-06", {
    est: 60,
    team: 1,
    total: 5650,
    tax: 650,
    rating: 3,
    ratedAt: at("2019-03-07", "10:00"),
  });
  await job(c4, "2019-03-07", { est: 60, team: 1, total: 0, tax: 0, reclean: true });
  // Retention: c1 cleans Jan + Feb, c2 Jan only → cohort Jan 2019 = 2 clients, M0 100%, M1 50%
  await job(c1, "2019-01-10", { est: 60, team: 1, total: 5650, tax: 650 });
  await job(c1, "2019-02-10", { est: 60, team: 1, total: 5650, tax: 650 });
  await job(c2, "2019-01-12", { est: 60, team: 1, total: 5650, tax: 650 });
  // Complaint Mar 10
  const t = await db.ticket.create({
    data: {
      type: "COMPLAINT",
      channel: "PHONE",
      priority: "NORMAL",
      status: "OPEN",
      subject: `${tag} complaint`,
      clientId: c4.id,
      createdAt: at("2019-03-10", "12:00"),
      slaDueAt: at("2019-03-11", "12:00"),
      lastMessageAt: at("2019-03-10", "12:00"),
    },
  });
  ids.tickets.push(t.id);

  // ── Staff: hourly $20, paid travel ── E1 J1 9:00–12:00 + 30 travel, E2 13:00–14:00 (no job), E3 J2 9:00–10:15
  const u = await db.user.create({ data: { email: `staff.${tag}@example.com`, name: "Rae Port" } });
  ids.users.push(u.id);
  const s = await db.staff.create({
    data: { userId: u.id, firstName: "Rae", lastName: tag, employmentType: "EMPLOYEE" },
  });
  ids.staff.push(s.id);
  await db.payRule.create({
    data: {
      name: `${tag} hourly`,
      type: "HOURLY",
      staffId: s.id,
      hourlyRateCents: 2000,
      paidTravel: true,
      effectiveFrom: d("2019-01-01"),
    },
  });
  const period = await db.payPeriod.create({
    data: { startDate: d("2019-03-03"), endDate: d("2019-03-16"), status: "APPROVED" },
  });
  ids.periods.push(period.id);
  const entry = (jobId: string | null, day: string, a: string, b: string, travel = 0) =>
    db.timeEntry.create({
      data: {
        staffId: s.id,
        jobId,
        payPeriodId: period.id,
        clockInAt: at(day, a),
        clockOutAt: at(day, b),
        travelMinutes: travel,
        status: "APPROVED",
      },
    });
  await entry(j1.id, "2019-03-05", "09:00", "12:00", 30);
  await entry(null, "2019-03-05", "13:00", "14:00");
  await entry(j2.id, "2019-03-06", "09:00", "10:15");
  await db.assignment.createMany({
    data: [
      { jobId: j1.id, staffId: s.id },
      { jobId: j2.id, staffId: s.id },
    ],
  });

  // ── Leads (sales, March 2019) + Google LSA spend $100 ──
  const lead = async (
    first: string,
    source: "WEBSITE_FORM" | "GOOGLE_LSA",
    status: "NEW" | "WON" | "LOST" | "QUOTE_SENT",
    responded: boolean,
  ) => {
    const l = await db.lead.create({
      data: {
        firstName: first,
        lastName: tag,
        source,
        status,
        createdAt: at("2019-03-12", "12:00"),
        firstRespondedAt: responded ? at("2019-03-12", "13:00") : null,
      },
    });
    ids.leads.push(l.id);
  };
  await lead("L1", "WEBSITE_FORM", "NEW", false);
  await lead("L2", "WEBSITE_FORM", "WON", true);
  await lead("L3", "GOOGLE_LSA", "LOST", true);
  await lead("L4", "GOOGLE_LSA", "QUOTE_SENT", false);
  await db.adSpend.upsert({
    where: { month_source: { month: d("2019-03-01"), source: "GOOGLE_LSA" } },
    update: { amountCents: 10000 },
    create: { month: d("2019-03-01"), source: "GOOGLE_LSA", amountCents: 10000 },
  });

  // ── Plans: weekly $150 from Jan 1 (open), bi-weekly $200 Feb 15 → Mar 10 ──
  for (const p of [
    { frequency: "WEEKLY" as const, priceCents: 15000, startDate: d("2019-01-01"), endDate: null },
    {
      frequency: "BIWEEKLY" as const,
      priceCents: 20000,
      startDate: d("2019-02-15"),
      endDate: d("2019-03-10"),
    },
  ]) {
    const plan = await db.recurringPlan.create({
      data: {
        clientId: c4.id,
        propertyId: c4.properties[0]!.id,
        serviceId: svcX,
        ...p,
        rrule: "FREQ=WEEKLY",
        windowStartMinute: 540,
        pricingSnapshot: {},
      },
    });
    ids.plans.push(plan.id);
  }
  await refreshReportViews();
});

afterAll(async () => {
  await db.reportRun.deleteMany({ where: { scheduleId: { in: ids.schedules } } });
  await db.reportSchedule.deleteMany({ where: { id: { in: ids.schedules } } });
  await db.assignment.deleteMany({ where: { jobId: { in: ids.jobs } } });
  await db.timeEntry.deleteMany({ where: { staffId: { in: ids.staff } } });
  await db.payRule.deleteMany({ where: { staffId: { in: ids.staff } } });
  await db.payPeriod.deleteMany({ where: { id: { in: ids.periods } } });
  await db.staff.deleteMany({ where: { id: { in: ids.staff } } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.refund.deleteMany({ where: { payment: { clientId: { in: ids.clients } } } });
  await db.payment.deleteMany({ where: { clientId: { in: ids.clients } } });
  await db.creditNote.deleteMany({ where: { clientId: { in: ids.clients } } });
  await db.invoice.deleteMany({ where: { id: { in: ids.invoices } } });
  await db.ticket.deleteMany({ where: { id: { in: ids.tickets } } });
  await db.job.deleteMany({ where: { id: { in: ids.jobs } } });
  await db.recurringPlan.deleteMany({ where: { id: { in: ids.plans } } });
  await db.lead.deleteMany({ where: { id: { in: ids.leads } } });
  await db.adSpend.deleteMany({ where: { month: d("2019-03-01") } });
  await db.client.deleteMany({ where: { id: { in: ids.clients } } });
  await refreshReportViews();
  await db.$disconnect();
});

const run = async (
  key: string,
  params: Record<string, string> = {},
  viewer = owner,
  range = MARCH,
) => {
  const r = await runReport({ key, params, viewer, today: TODAY, range });
  if (!r.ok) throw new Error(r.error);
  return r.result;
};
const kpi = (r: Awaited<ReturnType<typeof run>>, label: string) =>
  r.kpis.find((k) => k.label === label)?.value;

describe("revenue", () => {
  it("paid basis matches the Prisma sum of PAID invoices in the range", async () => {
    const r = await run("revenue");
    // A 20340 + B 11300 = 31640; net 18000 + 10000 = 28000; HST 2340 + 1300 = 3640
    expect(kpi(r, "Paid invoices (incl. HST)")).toBe(31640);
    expect(kpi(r, "Net revenue (before HST)")).toBe(28000);
    expect(kpi(r, "HST")).toBe(3640);
    expect(kpi(r, "Invoices")).toBe(2);
    const prisma = await db.invoice.aggregate({
      where: {
        status: "PAID",
        deletedAt: null,
        paidAt: { gte: new Date("2019-03-01T05:00:00Z"), lt: new Date("2019-04-01T04:00:00Z") },
      },
      _sum: { totalCents: true },
    });
    expect(kpi(r, "Paid invoices (incl. HST)")).toBe(prisma._sum.totalCents);
    expect(r.table.totals?.total).toBe(31640);
  });
  it("accrual basis and by-service breakdown (discount allocated per line)", async () => {
    expect(kpi(await run("revenue", { basis: "invoiced" }), "Invoiced (incl. HST)")).toBe(
      20340 + 11300 + 5650,
    );
    const r = await run("revenue", { group: "service" });
    // X: 15000 − 1500 + 5000 − 500 = 18000; Y: 10000
    expect(r.table.rows.map((x) => x.net)).toEqual([18000, 10000]);
    expect(r.table.totals?.net).toBe(28000);
  });
});

describe("revenue boundaries", () => {
  it("counts a payment at 23:30 Toronto on the last day, not one at 23:30 the day before the range", async () => {
    const c = ids.clients[0]!;
    const mk = (n: string, paidAt: string) =>
      db.invoice.create({
        data: {
          number: `${tag}-${n}`,
          clientId: c,
          status: "PAID",
          issueDate: d("2019-02-15"),
          dueDate: d("2019-02-15"),
          subtotalCents: 1000,
          taxCents: 130,
          totalCents: 1130,
          amountPaidCents: 1130,
          paidAt: new Date(paidAt),
        },
      });
    const inside = await mk("D", "2019-04-01T03:30:00Z"); // Mar 31 23:30 EDT
    const outside = await mk("E", "2019-03-01T04:30:00Z"); // Feb 28 23:30 EST
    ids.invoices.push(inside.id, outside.id);
    try {
      const r = await run("revenue", { granularity: "month" }, owner, MARCH);
      expect(kpi(r, "Paid invoices (incl. HST)")).toBe(31640 + 1130);
    } finally {
      await db.invoice.deleteMany({ where: { id: { in: [inside.id, outside.id] } } });
    }
  });
});

describe("MRR", () => {
  it("weekly 15000 × 52/12 = 65000 in March; February adds bi-weekly 20000 × 26/12 = 43333", async () => {
    const r = await run("mrr", {}, owner, { from: "2019-02-01", to: "2019-03-31" });
    expect(r.table.rows.map((x) => x.mrr)).toEqual([65000 + 43333, 65000]);
  });
});

describe("leads", () => {
  it("funnel, conversion and cost per lead", async () => {
    const r = await run("leads");
    expect(kpi(r, "Leads")).toBe(4);
    expect(kpi(r, "Won")).toBe(1);
    expect(kpi(r, "Conversion")).toBe(2500);
    expect(r.extra?.rows.map((x) => x.count)).toEqual([4, 3, 0, 2, 1]); // contacted L2 L3 L4(quote) · quoted L2(won) L4
    const lsa = r.table.rows.find((x) => x.source === "Google LSA")!;
    expect(lsa).toMatchObject({ leads: 2, spend: 10000, cpl: 5000, won: 0, cpw: null });
  });
});

describe("staff", () => {
  it("utilisation: billable 255 ÷ paid 345 (315 worked + 30 travel); cost $20/h × 345 min = 11500 = 76.67% of 15000", async () => {
    const r = await run("utilisation");
    expect(kpi(r, "Paid hours")).toBe(345);
    expect(kpi(r, "Billable hours")).toBe(255);
    expect(kpi(r, "Utilisation")).toBe(7391);
    expect(kpi(r, "Est. labour cost")).toBe(11500);
    expect(kpi(r, "Labour cost % of revenue")).toBe(7667);
  });
  it("labour cost is hidden from non-financial viewers", async () => {
    const r = await run("utilisation", {}, office);
    expect(kpi(r, "Est. labour cost")).toBeUndefined();
    expect(r.table.columns.some((c) => c.key === "cost")).toBe(false);
  });
  it("actual vs estimated: 255 vs 240 (+6.25%), J2 over by 25%", async () => {
    const r = await run("job_hours");
    expect(kpi(r, "Estimated")).toBe(240);
    expect(kpi(r, "Actual")).toBe(255);
    expect(kpi(r, "Variance")).toBe(625);
    expect(kpi(r, "Over by > 15%")).toBe(1);
  });
});

describe("clients & quality", () => {
  it("January cohort: 2 clients, 100% in M0, 50% in M1", async () => {
    const r = await run("retention", {}, owner, { from: "2019-01-01", to: "2019-03-31" });
    expect(r.table.rows[0]).toMatchObject({ clients: 2, m0: 10000, m1: 5000, m2: 0 });
  });
  it("March: rating 4.0 from 2, 1 complaint, re-clean rate 1 ÷ 2 visits", async () => {
    const r = await run("quality", { granularity: "month" });
    expect(r.table.totals).toMatchObject({
      visits: 2,
      ratings: 2,
      avgRating: 4,
      complaints: 1,
      recleans: 1,
      recleanRate: 5000,
    });
  });
});

describe("finance", () => {
  it("receivables: invoice C is 21 days overdue on Apr 15", async () => {
    const r = await run("receivables");
    expect(r.table.rows.find((x) => x.clientName === `Report ${tag} 3`)).toMatchObject({
      d1_30: 5650,
      total: 5650,
    });
  });
  it("payments 31640 by method; refunds 1000 = 3.16% of received", async () => {
    const p = await run("payments", { granularity: "month" });
    expect(kpi(p, "Received (all methods)")).toBe(31640);
    expect(p.table.totals).toMatchObject({ CARD: 20340, INTERAC: 11300, count: 2 });
    const f = await run("refunds");
    expect(kpi(f, "Refunded")).toBe(1000);
    expect(kpi(f, "% of payments received")).toBe(316);
  });
  it("HST: 2340 + 1300 + 650 charged − 115 on the credit note = 4175", async () => {
    const r = await run("hst");
    expect(r.table.totals).toMatchObject({ sales: 33000, hst: 4290, cnTax: 115, net: 4175 });
  });
  it("payroll: 345 regular minutes, gross 10500 + 1000 travel = 11500", async () => {
    const r = await run("payroll", { periodId: ids.periods[0]! });
    expect(r.table.totals).toMatchObject({ regular: 345, overtime: 0, gross: 11500 });
  });
});

describe("access", () => {
  it("finance users see financial reports only; operations need reports.view", async () => {
    expect(
      (await runReport({ key: "revenue", params: {}, viewer: finance, today: TODAY, range: MARCH }))
        .ok,
    ).toBe(true);
    expect(
      await runReport({ key: "leads", params: {}, viewer: finance, today: TODAY, range: MARCH }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await runReport({ key: "revenue", params: {}, viewer: office, today: TODAY, range: MARCH }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await runReport({
        key: "revenue",
        params: {},
        viewer: { permissions: new Set<Permission>(ROLE_PERMISSIONS.TEAM_LEAD) },
        today: TODAY,
        range: MARCH,
      }),
    ).toMatchObject({ ok: false, status: 403 });
  });
});

describe("scheduled reports", () => {
  it("emails the PDF once per slot to recipients who can see it", async () => {
    const saved = await saveSchedule(
      { id: ownerUserId },
      {
        name: `Weekly ${tag}`,
        reportKey: "revenue",
        frequency: "WEEKLY",
        weekday: 1,
        hour: 7,
        recipientIds: [ownerUserId],
      },
      new Date("2026-11-16T10:00:00Z"),
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    ids.schedules.push(saved.id);
    // Next Monday 07:00 Toronto after Mon Nov 16 05:00 Toronto = Nov 16 07:00 EST = 12:00 UTC
    expect(saved.nextRunAt).toBe("2026-11-16T12:00:00.000Z");
    const r1 = await runDueSchedules(new Date("2026-11-16T12:05:00Z"));
    expect(r1.sent).toBe(1);
    const again = await runDueSchedules(new Date("2026-11-16T12:06:00Z"));
    expect(again.sent).toBe(0);
    const s = await db.reportSchedule.findUniqueOrThrow({
      where: { id: saved.id },
      include: { runs: true },
    });
    expect(s.runs).toHaveLength(1);
    expect(s.runs[0]).toMatchObject({ status: "SENT", fromYmd: "2026-11-09", toYmd: "2026-11-15" });
    expect(s.nextRunAt.toISOString()).toBe("2026-11-23T12:00:00.000Z");
    const ownerEmail = (await db.user.findUniqueOrThrow({ where: { id: ownerUserId } })).email;
    const files = (await readdir(OUTBOX_DIR)).filter(
      (f) => f.endsWith(".json") && f.includes(ownerEmail.replace(/[^a-z0-9@.]/gi, "_")),
    );
    const mails = await Promise.all(
      files.map(
        async (f) =>
          JSON.parse(await readFile(path.join(OUTBOX_DIR, f), "utf8")) as {
            subject: string;
            attachments?: { filename: string; contentType: string; bytes?: number }[];
          },
      ),
    );
    const mail = mails.find((m) => m.subject.startsWith(`Weekly ${tag}:`));
    expect(mail?.attachments?.[0]).toMatchObject({
      filename: "brightnest-revenue-2026-11-09-to-2026-11-15.pdf",
      contentType: "application/pdf",
    });
    expect(mail?.attachments?.[0]?.bytes).toBeGreaterThan(1000);
  });
});
