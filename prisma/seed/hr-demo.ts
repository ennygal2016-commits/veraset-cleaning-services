/**
 * Staff & HR demo (runs after billing): applicants across the hiring pipeline, a new hire part-way
 * through onboarding, performance notes, encrypted payroll details to reveal, timesheet flags in
 * the period waiting for approval, a bonus, and the minimum-wage setting.
 */
import type { PrismaClient } from "@prisma/client";

import { encrypt } from "../../src/server/crypto";

import { shiftDay, torontoToday } from "./util";

const APPLICANTS = [
  {
    first: "Rosa",
    last: "Delgado",
    stage: "APPLIED",
    role: "Cleaner",
    city: "Sudbury",
    vehicle: false,
  },
  {
    first: "Kwame",
    last: "Mensah",
    stage: "PHONE_SCREEN",
    role: "Cleaner",
    city: "Hanmer",
    vehicle: true,
  },
  {
    first: "Lena",
    last: "Novak",
    stage: "INTERVIEW",
    role: "Team lead",
    city: "Lively",
    vehicle: true,
  },
  {
    first: "Arjun",
    last: "Patel",
    stage: "TRIAL_SHIFT",
    role: "Cleaner",
    city: "Sudbury",
    vehicle: false,
  },
] as const;

export async function seedHrDemo(db: PrismaClient, ctx: { officeUserId: string }) {
  const today = torontoToday();
  for (const [i, a] of APPLICANTS.entries()) {
    const email = `${a.first}.${a.last}@applicant.example.com`.toLowerCase();
    await db.user.create({
      data: {
        email,
        name: `${a.first} ${a.last}`,
        status: "INVITED",
        staff: {
          create: {
            firstName: a.first,
            lastName: a.last,
            phone: `416555${String(2100 + i)}`,
            status: "APPLICANT",
            hiringStage: a.stage,
            hasVehicle: a.vehicle,
            languages: i % 2 ? ["English", "Twi"] : ["English", "Spanish"],
            application: {
              role: a.role,
              city: a.city,
              availability: ["Weekdays", "Mornings"],
              experience: i ? "2 years residential cleaning" : null,
              eligibleToWork: true,
              submittedAt: new Date(Date.now() - (i + 2) * 86_400_000).toISOString(),
            },
            documents: { create: { type: "RESUME", name: "Résumé.pdf" } },
          },
        },
      },
    });
  }

  // A new hire, part-way through onboarding.
  const cleaner = await db.role.findUniqueOrThrow({ where: { key: "CLEANER" } });
  const rule = await db.payRule.findFirst({
    where: { staffId: null, type: "HOURLY" },
    orderBy: { createdAt: "asc" },
  });
  const hire = await db.user.create({
    data: {
      email: "jade.morin@brightnest.test",
      name: "Jade Morin",
      status: "ACTIVE",
      roles: { create: { roleId: cleaner.id } },
      staff: {
        create: {
          firstName: "Jade",
          lastName: "Morin",
          employeeNumber: "E-1050",
          status: "ONBOARDING",
          hiringStage: "HIRED",
          hireDate: new Date(`${shiftDay(today, -3)}T00:00:00Z`),
          defaultPayRuleId: rule?.id ?? null,
          maxHoursPerWeek: 40,
        },
      },
    },
    include: { staff: true },
  });
  const steps = [
    "Employment contract e-signed",
    "SIN and bank details collected",
    "Police check on file",
    "WHMIS training completed",
    "Training: safety, chemicals and PPE",
    "Training: staff app, check-in and checklists",
    "Kit issued (uniform, caddy, supplies)",
    "Shadow shift with a team lead",
  ];
  const keys = [
    "contract",
    "payroll",
    "police",
    "whmis",
    "training-safety",
    "training-app",
    "kit",
    "shadow",
  ];
  await db.staffChecklistItem.createMany({
    data: steps.map((label, i) => ({
      staffId: hire.staff!.id,
      list: "ONBOARDING",
      key: keys[i]!,
      label,
      sortOrder: i,
      doneAt: i < 3 ? new Date() : null,
      doneById: i < 3 ? ctx.officeUserId : null,
    })),
  });

  // Performance log, payroll details for the reveal demo.
  const staff = await db.staff.findMany({
    where: { status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    take: 3,
  });
  if (staff[0]) {
    await db.staffNote.createMany({
      data: [
        {
          staffId: staff[0].id,
          kind: "COMMENDATION",
          body: "Client sent a thank-you card for the move-out clean on Lasalle Blvd.",
          authorId: ctx.officeUserId,
          createdAt: new Date(Date.now() - 20 * 86_400_000),
        },
        {
          staffId: staff[0].id,
          kind: "WARNING",
          body: "Arrived 40 min late without calling ahead. Reminded of the call-ahead policy.",
          authorId: ctx.officeUserId,
          createdAt: new Date(Date.now() - 6 * 86_400_000),
        },
      ],
    });
  }
  for (const [i, s] of staff.entries())
    await db.staff.update({
      where: { id: s.id },
      data: {
        sinEnc: encrypt(`04${i}55${i}789`, "Staff.sin"),
        bankAccountEnc: encrypt(`1234${i}-004-12345${i}7`, "Staff.bankAccount"),
        uniformSizes: {
          shirt: ["S", "M", "L"][i],
          pants: ["28", "32", "34"][i],
          shoes: ["7", "9", "10"][i],
        },
      },
    });

  // Flags in the period waiting for approval: one geofence miss, one manual correction; plus a bonus.
  const period = await db.payPeriod.findFirst({
    where: { status: "OPEN" },
    orderBy: { startDate: "asc" },
  });
  if (period) {
    const entries = await db.timeEntry.findMany({
      where: { payPeriodId: period.id, clockOutAt: { not: null } },
      orderBy: { clockInAt: "asc" },
      take: 2,
    });
    if (entries[0])
      await db.timeEntry.update({ where: { id: entries[0].id }, data: { clockInDistanceM: 320 } });
    if (entries[1])
      await db.timeEntry.update({
        where: { id: entries[1].id },
        data: {
          manuallyEdited: true,
          method: "ADMIN_CORRECTION",
          correctionReason: "Forgot to check out; confirmed with team lead",
        },
      });
    if (staff[1])
      await db.payAdjustment.create({
        data: {
          payPeriodId: period.id,
          staffId: staff[1].id,
          kind: "BONUS",
          amountCents: 5000,
          note: "Five 5-star ratings in a row",
          createdById: ctx.officeUserId,
        },
      });
  }

  await db.setting.upsert({
    where: { key: "payroll" },
    create: {
      key: "payroll",
      value: { minimumWageCents: 1760 },
      description: "Ontario general minimum wage in cents — indexed every October 1; keep current",
    },
    update: {},
  });
}
