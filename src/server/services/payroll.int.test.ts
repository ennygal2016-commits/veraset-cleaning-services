/**
 * Pay period flow against the real database (Phase 12 "done when"): entries approved → period
 * approved → exported (generic + Wagepoint) → locked; manual edits need a second person; check-in
 * geofence; hiring creates the login and onboarding; document reminders go out once.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseCsv } from "@/lib/csv";
import { ROLE_PERMISSIONS, type Permission } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { deleteBillingFor } from "@/test/billing-cleanup";

import { approveEntries, approvePeriod, decideEdit, getTimesheet, requestEdit } from "./payroll";
import { exportPeriod, readExportFile } from "./payroll-export";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "./pricing-time";
import { hire, sendDocumentReminders } from "./staff/hr";
import { checkIn, checkOut } from "./staff/time";

const tag = `pay${Date.now()}`;
type Actor = { id: string; permissions: ReadonlySet<Permission> };
let office: Actor;
let owner: Actor;
let periodId: string;
let staffId: string;
const START = "2025-01-05"; // a Sunday, far from seed data

beforeAll(async () => {
  const [o, w] = await Promise.all([
    db.user.findFirstOrThrow({ where: { roles: { some: { role: { key: "OFFICE_MANAGER" } } } } }),
    db.user.findFirstOrThrow({ where: { roles: { some: { role: { key: "OWNER" } } } } }),
  ]);
  office = { id: o.id, permissions: new Set(ROLE_PERMISSIONS.OFFICE_MANAGER) };
  owner = { id: w.id, permissions: new Set(ROLE_PERMISSIONS.OWNER) };
  const rule = await db.payRule.create({
    data: {
      name: `Hourly ${tag}`,
      type: "HOURLY",
      hourlyRateCents: 2500,
      mileageRateCents: 50,
      effectiveFrom: new Date("2024-01-01"),
    },
  });
  const u = await db.user.create({
    data: {
      email: `worker.${tag}@example.com`,
      name: "Pat Worker",
      staff: {
        create: {
          firstName: "Pat",
          lastName: tag,
          employeeNumber: `T-${tag.slice(-6)}`,
          defaultPayRuleId: rule.id,
        },
      },
    },
    include: { staff: true },
  });
  staffId = u.staff!.id;
  periodId = (
    await db.payPeriod.create({
      data: {
        startDate: new Date(`${START}T00:00:00Z`),
        endDate: new Date(`${addDaysYmd(START, 13)}T00:00:00Z`),
      },
    })
  ).id;
  // Week 1: 6 × 8 h = 48 h (4 h overtime). Week 2: 5 × 8 h = 40 h.
  const days = [
    ...[1, 2, 3, 4, 5, 6].map((d) => addDaysYmd(START, d)),
    ...[8, 9, 10, 11, 12].map((d) => addDaysYmd(START, d)),
  ];
  for (const day of days) {
    const start = torontoMinuteToUtc(day, 8 * 60);
    await db.timeEntry.create({
      data: {
        staffId,
        payPeriodId: periodId,
        clockInAt: start,
        clockOutAt: new Date(start.getTime() + 8 * 3_600_000),
        status: "SUBMITTED",
        mileageKm: 10,
      },
    });
  }
});

afterAll(async () => {
  await db.timeEntry.deleteMany({ where: { staffId } });
  await db.payrollExport.deleteMany({ where: { payPeriodId: periodId } });
  await db.payPeriod.deleteMany({ where: { id: periodId } });
  await db.staff.deleteMany({ where: { lastName: { contains: tag } } });
  await db.payRule.deleteMany({ where: { name: { contains: tag } } });
  await db.user.deleteMany({ where: { email: { contains: tag } } });
  await db.$disconnect();
});

describe("pay period: approve and export", () => {
  it("a manual edit needs a second person; then entries and the period are approved", async () => {
    const entry = await db.timeEntry.findFirstOrThrow({
      where: { staffId },
      orderBy: { clockInAt: "asc" },
    });
    expect(
      (
        await requestEdit(office, entry.id, {
          clockInAt: entry.clockInAt,
          clockOutAt: new Date(entry.clockOutAt!.getTime() + 30 * 60_000),
          breakMinutes: 30,
          reason: "Stayed late, confirmed by lead",
        })
      ).ok,
    ).toBe(true);
    expect(await approvePeriod(office, periodId)).toMatchObject({
      ok: false,
      error: expect.stringContaining("not approved"),
    });
    expect(await decideEdit(office, entry.id, true)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Someone other"),
    });
    expect((await decideEdit(owner, entry.id, true)).ok).toBe(true);
    expect(await db.timeEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({
      manuallyEdited: true,
      breakMinutes: 30,
      method: "ADMIN_CORRECTION",
    });
    expect(await approveEntries(office, periodId, null)).toMatchObject({
      ok: true,
      approved: 11,
      skipped: 0,
    });
    expect((await approvePeriod(office, periodId)).ok).toBe(true);
    expect((await db.payPeriod.findUniqueOrThrow({ where: { id: periodId } })).status).toBe(
      "APPROVED",
    );
  });

  it("pay: 44 regular + 4 OT in week 1 (the edit added 0 net minutes: +30 out, 30 break), 40 in week 2", async () => {
    const sheet = (await getTimesheet(periodId))!;
    const row = sheet.rows.find((r) => r.staff.id === staffId)!;
    expect(row.flags).toEqual(expect.arrayContaining(["manual_edit", "overtime"]));
    expect(row.pay).toMatchObject({ regularMinutes: (44 + 40) * 60, overtimeMinutes: 240 });
    const ot = row.pay!.lines.find((l) => l.code === "OT")!;
    expect(ot).toMatchObject({ rateCents: 3750, amountCents: 15000 });
    expect(row.pay!.grossCents).toBe(84 * 2500 + 15000);
    expect(row.pay!.lines.find((l) => l.code === "MILEAGE")!.amountCents).toBe(11 * 10 * 50);
  });

  it("export (generic + Wagepoint) locks the period; locked entries can't be edited", async () => {
    const generic = await exportPeriod(owner, periodId, "generic");
    expect(generic.ok).toBe(true);
    expect((await db.payPeriod.findUniqueOrThrow({ where: { id: periodId } })).status).toBe(
      "EXPORTED",
    );
    const exp = await db.payrollExport.findUniqueOrThrow({
      where: { id: (generic as { exportId: string }).exportId },
    });
    const rows = parseCsv((await readExportFile(exp.fileKey!))!.toString("utf8"));
    const mine = rows.find((r) => r[1] === `Pat ${tag}`)!;
    expect(mine[5]).toBe("4.00"); // overtime hours
    expect(mine[16]).toBe(((84 * 2500 + 15000) / 100).toFixed(2)); // gross
    const wp = await exportPeriod(owner, periodId, "wagepoint");
    const wpRows = parseCsv(
      (await readExportFile(
        (
          await db.payrollExport.findUniqueOrThrow({
            where: { id: (wp as { exportId: string }).exportId },
          })
        ).fileKey!,
      ))!.toString("utf8"),
    );
    expect(wpRows[0]).toEqual([
      "Employee Number",
      "First Name",
      "Last Name",
      "Earning Type",
      "Hours",
      "Rate",
      "Amount",
      "Period Start",
      "Period End",
    ]);
    expect(wpRows.find((r) => r[2] === tag && r[3] === "Overtime")).toEqual([
      `T-${tag.slice(-6)}`,
      "Pat",
      tag,
      "Overtime",
      "4.00",
      "37.50",
      "150.00",
      START,
      addDaysYmd(START, 13),
    ]);
    const entry = await db.timeEntry.findFirstOrThrow({ where: { staffId } });
    expect(
      await requestEdit(office, entry.id, {
        clockInAt: entry.clockInAt,
        clockOutAt: entry.clockOutAt!,
        breakMinutes: 0,
        reason: "Trying after export",
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("locked") });
    expect(await exportPeriod(office, periodId, "generic")).toMatchObject({ ok: false }); // office manager lacks payroll.export
  });
});

describe("check-in geofence, hiring, reminders", () => {
  it("check-in records the distance and flags beyond 150 m; check-out completes the visit", async () => {
    const service = await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } });
    const client = await db.client.create({
      data: {
        displayName: `Geo ${tag}`,
        properties: {
          create: {
            line1: "1 Geo St",
            city: "Sudbury",
            postalCode: "P3A 1A1",
            fsa: "P3A",
            latitude: 43.6629,
            longitude: -79.3304,
          },
        },
      },
      include: { properties: true },
    });
    const u = await db.user.findFirstOrThrow({ where: { email: `worker.${tag}@example.com` } });
    const start = new Date(Date.now() - 10 * 60_000);
    const job = await db.job.create({
      data: {
        clientId: client.id,
        propertyId: client.properties[0]!.id,
        serviceId: service.id,
        status: "SCHEDULED",
        serviceDate: new Date(`${torontoYmd(start)}T00:00:00Z`),
        windowStart: start,
        windowEnd: new Date(start.getTime() + 7_200_000),
        estimatedMinutes: 120,
        subtotalCents: 1,
        taxCents: 0,
        totalCents: 1,
        pricingSnapshot: {},
        assignments: { create: { staffId, publishedAt: new Date() } },
      },
    });
    expect(await checkIn(u.id, job.id, { lat: 43.6659, lng: -79.3304 })).toMatchObject({
      ok: false,
      error: expect.stringContaining("Add a reason"),
    }); // ~333 m north
    const r = await checkIn(
      u.id,
      job.id,
      { lat: 43.6659, lng: -79.3304 },
      { reason: "Parked down the street" },
    );
    expect(r).toMatchObject({ ok: true, withinGeofence: false });
    expect((r as { distanceM: number }).distanceM).toBeGreaterThan(300);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("IN_PROGRESS");
    expect(
      await checkOut(u.id, job.id, { lat: 43.6629, lng: -79.3305 }, { breakMinutes: 0 }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("before photo") });
    expect(
      (
        await checkOut(
          u.id,
          job.id,
          { lat: 43.6629, lng: -79.3305 },
          { breakMinutes: 0, photoSkipReason: "Camera broken" },
        )
      ).ok,
    ).toBe(true);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).photoSkipReason).toBe(
      "Camera broken",
    );
    // Completed visits are invoiced straight away (Phase 14), so the job ends up INVOICED.
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("INVOICED");
    expect(await db.invoiceLine.count({ where: { jobId: job.id } })).toBeGreaterThan(0);
    await deleteBillingFor({ jobIds: [job.id], clientIds: [client.id] });
    await db.timeEntry.deleteMany({ where: { jobId: job.id } });
    await db.job.delete({ where: { id: job.id } });
    await db.client.delete({ where: { id: client.id } });
  });

  it("hiring gives the cleaner role, an active login, an employee number and the onboarding checklist", async () => {
    const u = await db.user.create({
      data: {
        email: `applicant.${tag}@example.com`,
        status: "INVITED",
        staff: {
          create: {
            firstName: "Ana",
            lastName: `App ${tag}`,
            status: "APPLICANT",
            hiringStage: "TRIAL_SHIFT",
          },
        },
      },
      include: { staff: true },
    });
    expect((await hire(office, u.staff!.id)).ok).toBe(true);
    const after = await db.staff.findUniqueOrThrow({
      where: { id: u.staff!.id },
      include: { user: { include: { roles: { include: { role: true } } } }, checklist: true },
    });
    expect(after).toMatchObject({ status: "ONBOARDING", hiringStage: "HIRED" });
    expect(after.employeeNumber).toMatch(/^E-\d{4}$/);
    expect(after.user.status).toBe("ACTIVE");
    expect(after.user.roles.map((r) => r.role.key)).toEqual(["CLEANER"]);
    expect(after.checklist.filter((c) => c.list === "ONBOARDING")).toHaveLength(8);
  });

  it("document reminders go out at 30 days, once", async () => {
    const doc = await db.staffDocument.create({
      data: {
        staffId,
        type: "WHMIS",
        name: "WHMIS",
        expiresOn: new Date(`${addDaysYmd(torontoYmd(new Date()), 20)}T00:00:00Z`),
      },
    });
    await db.staff.update({ where: { id: staffId }, data: { status: "ACTIVE" } });
    expect(await sendDocumentReminders()).toBeGreaterThanOrEqual(1);
    expect(
      (await db.staffDocument.findUniqueOrThrow({ where: { id: doc.id } })).reminded30At,
    ).not.toBeNull();
    const again = await sendDocumentReminders();
    const doc2 = await db.staffDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(doc2.reminded7At).toBeNull();
    expect(again).toBe(0);
  });
});
