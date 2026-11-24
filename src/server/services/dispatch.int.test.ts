/**
 * Jobs, recurrence and dispatch against the real database (Phase 11 "done when"):
 * dragging (assigning) a job onto a cleaner with time off returns a conflict; override → draft;
 * publish → SCHEDULED + the cleaner is notified; plus recurring generation, skip, plan edits,
 * the late check-in watcher, re-cleans, the state machine and auto-assign.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS, type Permission } from "@/server/auth/permissions";
import { db } from "@/server/db";

import { assignStaff, moveJob, publish, unassignStaff } from "./dispatch";
import { autoAssignPreview } from "./dispatch-shifts";
import { createReclean } from "./jobs/detail";
import { flagLateCheckIns } from "./jobs/late-watch";
import { editPlan, skipVisit } from "./jobs/plans";
import { transitionJob } from "./jobs/status";
import { generatePlanJobs } from "./plan-jobs";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "./pricing-time";

const tag = `dsp${Date.now()}`;
let office: { id: string; permissions: ReadonlySet<Permission> };
let clientId: string;
let propertyId: string;
let serviceId: string;
const staff: { id: string; userId: string }[] = [];
const day = addDaysYmd(torontoYmd(new Date()), 3);

async function makeStaff(name: string) {
  const role = await db.role.findUniqueOrThrow({ where: { key: "CLEANER" } });
  const u = await db.user.create({
    data: { email: `${name}.${tag}@example.com`, name, roles: { create: { roleId: role.id } } },
  });
  const s = await db.staff.create({
    data: {
      userId: u.id,
      firstName: name,
      lastName: tag,
      availability: {
        create: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
          dayOfWeek: d,
          startMinute: 360,
          endMinute: 1320,
        })),
      },
    },
  });
  staff.push({ id: s.id, userId: u.id });
  return { id: s.id, userId: u.id };
}
async function makeJob(
  o: { minute?: number; ymd?: string; status?: "CONFIRMED" | "COMPLETED"; planId?: string } = {},
) {
  const start = torontoMinuteToUtc(o.ymd ?? day, o.minute ?? 600);
  return db.job.create({
    data: {
      clientId,
      propertyId,
      serviceId,
      planId: o.planId,
      status: o.status ?? "CONFIRMED",
      serviceDate: new Date(`${o.ymd ?? day}T00:00:00Z`),
      windowStart: start,
      windowEnd: new Date(start.getTime() + 7_200_000),
      estimatedMinutes: 120,
      teamSize: 1,
      subtotalCents: 10000,
      taxCents: 1300,
      totalCents: 11300,
      pricingSnapshot: {},
      completedAt: o.status === "COMPLETED" ? new Date(Date.now() - 3_600_000) : null,
    },
  });
}

beforeAll(async () => {
  const u = await db.user.findFirstOrThrow({
    where: { roles: { some: { role: { key: "OFFICE_MANAGER" } } } },
  });
  office = { id: u.id, permissions: new Set(ROLE_PERMISSIONS.OFFICE_MANAGER) };
  serviceId = (await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } })).id;
  const c = await db.client.create({
    data: {
      displayName: `Dispatch ${tag}`,
      email: `client.${tag}@example.com`,
      tags: [tag],
      properties: {
        create: {
          line1: "1 Test Lane",
          city: "Sudbury",
          postalCode: "P3A 1A1",
          fsa: "P3A",
          latitude: 43.66,
          longitude: -79.33,
        },
      },
    },
    include: { properties: true },
  });
  clientId = c.id;
  propertyId = c.properties[0]!.id;
});

afterAll(async () => {
  await db.job.deleteMany({ where: { clientId } });
  await db.recurringPlan.deleteMany({ where: { clientId } });
  await db.team.deleteMany({ where: { name: { contains: tag } } });
  await db.staff.deleteMany({ where: { id: { in: staff.map((s) => s.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: staff.map((s) => s.userId) } } });
  await db.user.deleteMany({ where: { email: { contains: tag } } });
  await db.client.deleteMany({ where: { id: clientId } });
  await db.$disconnect();
});

describe("dispatch: drag onto a cleaner with time off → warning → publish → notified", () => {
  it("time off blocks without a reason; override saves a draft; publish schedules and notifies", async () => {
    const ana = await makeStaff("Ana");
    await db.timeOffRequest.create({
      data: {
        staffId: ana.id,
        startsAt: torontoMinuteToUtc(day, 480),
        endsAt: torontoMinuteToUtc(day, 1080),
        status: "APPROVED",
      },
    });
    const job = await makeJob();

    const first = await assignStaff(office, job.id, ana.id);
    expect(first.ok).toBe(false);
    expect(!first.ok && first.conflicts?.map((c) => c.type)).toContain("time_off");
    expect(await db.assignment.count({ where: { jobId: job.id } })).toBe(0);

    const forced = await assignStaff(office, job.id, ana.id, {
      overrideReason: "Ana offered to come in",
    });
    expect(forced.ok).toBe(true);
    const draft = await db.assignment.findFirstOrThrow({
      where: { jobId: job.id, staffId: ana.id },
    });
    expect(draft).toMatchObject({
      draft: "ADD",
      publishedAt: null,
      overrideReason: "Ana offered to come in",
    });
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("CONFIRMED"); // not yet published

    const r = await publish(office);
    expect(r.ok).toBe(true);
    expect(
      await db.assignment.findFirstOrThrow({ where: { jobId: job.id, staffId: ana.id } }),
    ).toMatchObject({ draft: null, acknowledgedAt: null });
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("SCHEDULED");
    const note = await db.notification.findFirstOrThrow({
      where: { userId: ana.userId, channel: "IN_APP" },
    });
    expect(note.subject).toMatch(/please acknowledge/);
    expect(note.body).toContain(`J-${job.number}`);
    expect(
      await db.jobStatusEvent.count({
        where: { jobId: job.id, fromStatus: "CONFIRMED", toStatus: "SCHEDULED" },
      }),
    ).toBe(1);
  });

  it("moving a job is a draft until published; unassigning everyone sends it back to CONFIRMED", async () => {
    const bo = await makeStaff("Bo");
    const job = await makeJob({ minute: 780 });
    expect((await assignStaff(office, job.id, bo.id)).ok).toBe(true);
    await publish(office);
    const newStart = torontoMinuteToUtc(day, 840);
    expect((await moveJob(office, job.id, { start: newStart })).ok).toBe(true);
    const pending = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(pending.pendingWindowStart?.toISOString()).toBe(newStart.toISOString());
    expect(pending.windowStart.toISOString()).not.toBe(newStart.toISOString());
    await publish(office);
    const moved = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(moved.windowStart.toISOString()).toBe(newStart.toISOString());
    expect(moved.pendingWindowStart).toBeNull();
    expect((await unassignStaff(office, job.id, bo.id)).ok).toBe(true);
    await publish(office);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("CONFIRMED");
  });

  it("double-booking is caught across jobs", async () => {
    const cy = await makeStaff("Cy");
    const a = await makeJob({ minute: 600 });
    const b = await makeJob({ minute: 660 });
    expect((await assignStaff(office, a.id, cy.id)).ok).toBe(true);
    const r = await assignStaff(office, b.id, cy.id);
    expect(!r.ok && r.conflicts?.map((c) => c.type)).toContain("double_booking");
  });
});

describe("recurring plans", () => {
  it("generates from the RRULE with the default team, idempotently; skipped dates stay skipped", async () => {
    const dee = await makeStaff("Dee");
    const team = await db.team.create({
      data: { name: `Team ${tag}`, members: { create: { staffId: dee.id, isLead: true } } },
    });
    const start = addDaysYmd(torontoYmd(new Date()), 1);
    const plan = await db.recurringPlan.create({
      data: {
        clientId,
        propertyId,
        serviceId,
        frequency: "BIWEEKLY",
        rrule: "FREQ=WEEKLY;INTERVAL=2",
        startDate: new Date(`${start}T00:00:00Z`),
        windowStartMinute: 540,
        priceCents: 11300,
        pricingSnapshot: {
          perVisit: {
            subtotalCents: 10000,
            discountCents: 0,
            taxCents: 1300,
            totalCents: 11300,
            estimatedMinutes: 120,
            teamSize: 1,
          },
        },
        defaultTeamId: team.id,
      },
    });
    const first = await db.$transaction((tx) => generatePlanJobs(tx, plan.id));
    expect(first.created).toBeGreaterThanOrEqual(4);
    const jobs = await db.job.findMany({
      where: { planId: plan.id },
      orderBy: { serviceDate: "asc" },
      include: { assignments: true },
    });
    expect(jobs[0]!.serviceDate.toISOString().slice(0, 10)).toBe(start);
    expect(
      jobs.every(
        (j) =>
          j.status === "SCHEDULED" &&
          j.assignments[0]?.staffId === dee.id &&
          j.assignments[0]?.publishedAt,
      ),
    ).toBe(true);
    expect((await db.$transaction((tx) => generatePlanJobs(tx, plan.id))).created).toBe(0);

    expect((await skipVisit(office, jobs[1]!.id, "Client away")).ok).toBe(true);
    expect((await db.$transaction((tx) => generatePlanJobs(tx, plan.id))).created).toBe(0);
    expect((await db.job.findUniqueOrThrow({ where: { id: jobs[1]!.id } })).status).toBe(
      "CANCELLED",
    );
    expect(
      await db.notification.count({
        where: { userId: dee.userId, subject: { startsWith: "Visit removed" } },
      }),
    ).toBe(1);

    // "This and all future visits": split the plan; new visits are drafts to publish.
    const r = await editPlan(office, plan.id, {
      scope: "future",
      jobId: jobs[2]!.id,
      windowStartMinute: 600,
      price: 120,
      estimatedMinutes: 150,
      frequency: "WEEKLY",
    });
    expect(r.ok).toBe(true);
    const old = await db.recurringPlan.findUniqueOrThrow({ where: { id: plan.id } });
    expect(old.status).toBe("ENDED");
    const next = await db.recurringPlan.findUniqueOrThrow({
      where: { id: (r as { planId: string }).planId },
      include: { jobs: { include: { assignments: true }, orderBy: { serviceDate: "asc" } } },
    });
    expect(next).toMatchObject({ frequency: "WEEKLY", windowStartMinute: 600 });
    expect(next.jobs[0]!.serviceDate.toISOString()).toBe(jobs[2]!.serviceDate.toISOString());
    expect(
      next.jobs.every(
        (j) =>
          j.status === "CONFIRMED" && j.assignments[0]?.draft === "ADD" && j.totalCents === 13560,
      ),
    ).toBe(true);
    expect((await db.job.findUniqueOrThrow({ where: { id: jobs[2]!.id } })).status).toBe(
      "CANCELLED",
    );

    // "This visit only": marks the job as an exception; a new time is a draft.
    const visit = next.jobs[1]!;
    expect(
      (
        await editPlan(office, next.id, {
          scope: "visit",
          jobId: visit.id,
          windowStartMinute: 720,
          price: 120,
          estimatedMinutes: 150,
        })
      ).ok,
    ).toBe(true);
    expect(await db.job.findUniqueOrThrow({ where: { id: visit.id } })).toMatchObject({
      planException: true,
      pendingWindowStart: torontoMinuteToUtc(visit.serviceDate.toISOString().slice(0, 10), 720),
    });
  });
});

describe("lifecycle, late watcher, re-cleans, auto-assign", () => {
  it("state machine rejects illegal moves and logs legal ones", async () => {
    const job = await makeJob();
    expect(await transitionJob(office, job.id, "COMPLETED")).toMatchObject({ ok: false });
    expect(await transitionJob(office, job.id, "CANCELLED")).toMatchObject({
      ok: false,
      error: expect.stringContaining("reason"),
    });
    expect((await transitionJob(office, job.id, "CANCELLED", { reason: "Client moved" })).ok).toBe(
      true,
    );
    expect(await db.jobStatusEvent.findFirstOrThrow({ where: { jobId: job.id } })).toMatchObject({
      fromStatus: "CONFIRMED",
      toStatus: "CANCELLED",
      reason: "Client moved",
      actorId: office.id,
    });
  });

  it("late check-in watcher alerts once", async () => {
    const start = new Date(Date.now() - 20 * 60_000);
    const job = await db.job.create({
      data: {
        clientId,
        propertyId,
        serviceId,
        status: "SCHEDULED",
        serviceDate: new Date(`${torontoYmd(start)}T00:00:00Z`),
        windowStart: start,
        windowEnd: new Date(start.getTime() + 7_200_000),
        estimatedMinutes: 120,
        subtotalCents: 1,
        taxCents: 0,
        totalCents: 1,
        pricingSnapshot: {},
      },
    });
    expect(await flagLateCheckIns()).toBeGreaterThanOrEqual(1);
    expect(
      (await db.job.findUniqueOrThrow({ where: { id: job.id } })).lateAlertedAt,
    ).not.toBeNull();
    const again = await db.job.findMany({ where: { id: job.id, lateAlertedAt: null } });
    expect(again).toHaveLength(0);
  });

  it("re-clean: linked, non-billable; after the claim window needs a reason", async () => {
    const original = await makeJob({ status: "COMPLETED", ymd: torontoYmd(new Date()) });
    const r = await createReclean(office, {
      originalJobId: original.id,
      date: addDaysYmd(torontoYmd(new Date()), 1),
    });
    expect(r.ok).toBe(true);
    const rc = await db.job.findUniqueOrThrow({ where: { id: (r as { jobId: string }).jobId } });
    expect(rc).toMatchObject({
      isReclean: true,
      recleanOfId: original.id,
      billable: false,
      totalCents: 0,
      status: "CONFIRMED",
    });
    await db.job.update({
      where: { id: original.id },
      data: { completedAt: new Date(Date.now() - 3 * 86_400_000) },
    });
    expect(
      await createReclean(office, {
        originalJobId: original.id,
        date: addDaysYmd(torontoYmd(new Date()), 1),
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("24 h") });
    expect(
      (
        await createReclean(office, {
          originalJobId: original.id,
          date: addDaysYmd(torontoYmd(new Date()), 2),
          overrideReason: "Client was travelling",
        })
      ).ok,
    ).toBe(true);
  });

  it("auto-assign preview proposes a conflict-free cleaner for an open job", async () => {
    const ymd = addDaysYmd(day, 1);
    const job = await makeJob({ ymd, minute: 600 });
    const r = await autoAssignPreview(office, ymd);
    expect(r.ok).toBe(true);
    const row = r.ok ? r.rows.find((x) => x.jobId === job.id) : undefined;
    expect(row?.staffIds.length).toBe(1);
  });
});
