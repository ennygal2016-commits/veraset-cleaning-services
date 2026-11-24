/**
 * Staff profile: read, edit, encrypted sensitive fields (SIN, bank) with an audited reveal
 * (staff.sensitive.reveal), pay rules, availability, zones/skills and the performance log.
 */
import "server-only";

import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { decryptOptional, encryptOptional, mask } from "@/server/crypto";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import type { StaffResult } from "./time";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null };
const isId = (v: string) => z.uuid().safeParse(v).success;
const DENIED = { ok: false as const, error: "You don't have permission to edit staff." };
const errs = (e: z.ZodError) =>
  Object.fromEntries(e.issues.map((i) => [String(i.path[0]), i.message]));

export async function getStaffProfile(id: string) {
  if (!isId(id)) return null;
  return db.staff.findFirst({
    where: { id, deletedAt: null },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          status: true,
          lastLoginAt: true,
          roles: { select: { role: { select: { key: true, name: true } } } },
        },
      },
      zones: { select: { id: true, name: true } },
      teams: { include: { team: { select: { id: true, name: true } } } },
      availability: { orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }] },
      timeOff: { orderBy: { startsAt: "desc" }, take: 30 },
      documents: { where: { deletedAt: null }, orderBy: [{ type: "asc" }, { expiresOn: "desc" }] },
      payRules: { where: { deletedAt: null }, orderBy: { effectiveFrom: "desc" } },
      defaultPayRule: true,
      checklist: { orderBy: [{ list: "asc" }, { sortOrder: "asc" }] },
      notes: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
      keysHeld: { where: { deletedAt: null }, select: { id: true, tag: true, status: true } },
      equipmentHeld: {
        where: { deletedAt: null },
        select: { id: true, name: true, serialNumber: true },
      },
    },
  });
}
export type StaffProfile = NonNullable<Awaited<ReturnType<typeof getStaffProfile>>>;

/** Masked view of sensitive fields (last 3 SIN digits only; bank account last 4). */
export function maskedSensitive(s: { sinEnc: string | null; bankAccountEnc: string | null }) {
  const sin = decryptOptional(s.sinEnc, "Staff.sin");
  const bank = decryptOptional(s.bankAccountEnc, "Staff.bankAccount");
  return {
    sin: sin ? mask(sin.replace(/\D/g, ""), 3) : null,
    bank: bank ? mask(bank.replace(/\D/g, ""), 4) : null,
  };
}

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);
export const staffSchema = z.object({
  firstName: z.string().trim().min(1, "Enter a first name").max(80),
  lastName: z.string().trim().min(1, "Enter a last name").max(80),
  preferredName: opt(80),
  phone: opt(30),
  employeeNumber: opt(20),
  employmentType: z.enum(["EMPLOYEE", "CONTRACTOR"]),
  status: z.enum(["APPLICANT", "ONBOARDING", "ACTIVE", "ON_LEAVE", "OFFBOARDED"]),
  hireDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  skills: z.array(z.string().trim().toLowerCase().min(1).max(40)).max(20).default([]),
  languages: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  zoneIds: z.array(z.uuid()).max(30).default([]),
  maxHoursPerWeek: z.coerce.number().int().min(1).max(60),
  hasVehicle: z.boolean().default(false),
  emergencyContactName: opt(120),
  emergencyContactPhone: opt(30),
  uniformSizes: z
    .object({ shirt: opt(10), pants: opt(10), shoes: opt(10), gloves: opt(10) })
    .partial()
    .default({}),
  backgroundCheckDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  roleKeys: z
    .array(z.enum(["CLEANER", "TEAM_LEAD"]))
    .max(2)
    .optional(),
});
export type StaffInput = z.input<typeof staffSchema>;

export async function updateStaff(
  user: Actor,
  id: string,
  raw: StaffInput,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(id)) return DENIED;
  const parsed = staffSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: "Check the staff details.", fieldErrors: errs(parsed.error) };
  const d = parsed.data;
  const before = await db.staff.findFirst({
    where: { id, deletedAt: null },
    include: { zones: { select: { id: true } } },
  });
  if (!before) return { ok: false, error: "Staff member not found." };
  if (
    d.employeeNumber &&
    (await db.staff.findFirst({
      where: { employeeNumber: d.employeeNumber, id: { not: id } },
      select: { id: true },
    }))
  )
    return {
      ok: false,
      error: "That employee number is taken.",
      fieldErrors: { employeeNumber: "Already used" },
    };
  await db.$transaction(async (tx) => {
    await tx.staff.update({
      where: { id },
      data: {
        firstName: d.firstName,
        lastName: d.lastName,
        preferredName: d.preferredName,
        phone: d.phone,
        employeeNumber: d.employeeNumber,
        employmentType: d.employmentType,
        status: d.status,
        hireDate: d.hireDate ? new Date(`${d.hireDate}T00:00:00Z`) : null,
        skills: [...new Set(d.skills)],
        languages: d.languages,
        maxHoursPerWeek: d.maxHoursPerWeek,
        hasVehicle: d.hasVehicle,
        emergencyContactName: d.emergencyContactName,
        emergencyContactPhone: d.emergencyContactPhone,
        uniformSizes: d.uniformSizes,
        backgroundCheckDate: d.backgroundCheckDate
          ? new Date(`${d.backgroundCheckDate}T00:00:00Z`)
          : null,
        zones: { set: d.zoneIds.map((z) => ({ id: z })) },
      },
    });
    if (d.roleKeys) {
      const roles = await tx.role.findMany({ where: { key: { in: ["CLEANER", "TEAM_LEAD"] } } });
      await tx.userRole.deleteMany({
        where: { userId: before.userId, roleId: { in: roles.map((r) => r.id) } },
      });
      for (const k of d.roleKeys)
        await tx.userRole.create({
          data: { userId: before.userId, roleId: roles.find((r) => r.key === k)!.id },
        });
    }
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Staff",
    entityId: id,
    before: {
      status: before.status,
      employmentType: before.employmentType,
      zones: before.zones.map((z) => z.id),
    },
    after: { ...d, sinEnc: undefined },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export const sensitiveSchema = z.object({
  sin: z
    .string()
    .trim()
    .optional()
    .refine(
      (v) => !v || v === "__clear__" || /^\d{3}[ -]?\d{3}[ -]?\d{3}$/.test(v),
      "Enter a 9-digit SIN",
    ),
  bank: z
    .string()
    .trim()
    .optional()
    .refine(
      (v) => !v || v === "__clear__" || /^\d{5}-\d{3}-\d{5,12}$/.test(v),
      "Use transit-institution-account, e.g. 12345-004-1234567",
    ),
});

/** Write-only: blank keeps the stored value, "__clear__" removes it. Values never go to the audit log. */
export async function updateSensitive(
  user: Actor,
  id: string,
  raw: z.input<typeof sensitiveSchema>,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !can(user, "staff.sensitive.reveal") || !isId(id))
    return { ok: false, error: "You don't have permission to change payroll details." };
  const parsed = sensitiveSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check the values.",
      fieldErrors: errs(parsed.error),
    };
  const v = (x: string | undefined, ctxKey: string) =>
    !x ? undefined : x === "__clear__" ? null : encryptOptional(x.replace(/\s/g, ""), ctxKey);
  await db.staff.update({
    where: { id },
    data: {
      sinEnc: v(parsed.data.sin, "Staff.sin"),
      bankAccountEnc: v(parsed.data.bank, "Staff.bankAccount"),
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Staff",
    entityId: id,
    after: { sinChanged: Boolean(parsed.data.sin), bankChanged: Boolean(parsed.data.bank) },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function revealSensitive(
  user: Actor,
  id: string,
  ctx: Ctx = {},
): Promise<StaffResult<{ sin: string | null; bank: string | null }>> {
  if (!can(user, "staff.sensitive.reveal") || !isId(id))
    return { ok: false, error: "You don't have permission to reveal payroll details." };
  const s = await db.staff.findFirst({
    where: { id, deletedAt: null },
    select: { sinEnc: true, bankAccountEnc: true },
  });
  if (!s) return { ok: false, error: "Staff member not found." };
  await logAudit({
    actor: { id: user.id },
    action: "REVEAL",
    entity: "Staff",
    entityId: id,
    after: { fields: [s.sinEnc && "sin", s.bankAccountEnc && "bankAccount"].filter(Boolean) },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return {
    ok: true,
    sin: decryptOptional(s.sinEnc, "Staff.sin"),
    bank: decryptOptional(s.bankAccountEnc, "Staff.bankAccount"),
  };
}

export const availabilitySchema = z
  .array(
    z
      .object({
        dayOfWeek: z.number().int().min(0).max(6),
        startMinute: z.number().int().min(0).max(1440),
        endMinute: z.number().int().min(0).max(1440),
      })
      .refine((b) => b.endMinute > b.startMinute, "End must be after start"),
  )
  .max(21);

export async function setAvailability(
  user: Actor,
  id: string,
  raw: z.input<typeof availabilitySchema>,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(id)) return DENIED;
  const parsed = availabilitySchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the availability." };
  await db.$transaction([
    db.availability.deleteMany({ where: { staffId: id } }),
    db.availability.createMany({ data: parsed.data.map((b) => ({ ...b, staffId: id })) }),
  ]);
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Staff",
    entityId: id,
    after: { availability: parsed.data },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export const payRuleSchema = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(["HOURLY", "PER_JOB", "PERCENT_OF_JOB"]),
  rate: z.coerce.number().min(0).max(100_000),
  paidTravel: z.boolean().default(true),
  mileageRate: z.coerce.number().min(0).max(5).default(0),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** New personal pay rule for this person from a date; the previous personal rule ends the day before. */
export async function addPayRule(
  user: Actor,
  staffId: string,
  raw: z.input<typeof payRuleSchema>,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !can(user, "payroll.view") || !isId(staffId))
    return { ok: false, error: "You don't have permission to change pay rules." };
  const parsed = payRuleSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the pay rule." };
  const d = parsed.data;
  const from = new Date(`${d.effectiveFrom}T00:00:00Z`);
  const amount =
    d.type === "PERCENT_OF_JOB"
      ? { percentBps: Math.round(d.rate * 100) }
      : d.type === "PER_JOB"
        ? { perJobCents: Math.round(d.rate * 100) }
        : { hourlyRateCents: Math.round(d.rate * 100) };
  // Ontario's general minimum wage is indexed every October: keep Setting "payroll" { minimumWageCents } current.
  const minWage =
    Number(
      (
        (await db.setting.findUnique({ where: { key: "payroll" } }))?.value as {
          minimumWageCents?: unknown;
        } | null
      )?.minimumWageCents,
    ) || 1760;
  if (d.type === "HOURLY" && Math.round(d.rate * 100) < minWage)
    return {
      ok: false,
      error: `Hourly pay can't be below the minimum wage set in Settings ($${(minWage / 100).toFixed(2)}).`,
    };
  const rule = await db.$transaction(async (tx) => {
    await tx.payRule.updateMany({
      where: { staffId, deletedAt: null, effectiveTo: null, effectiveFrom: { lt: from } },
      data: { effectiveTo: new Date(from.getTime() - 86_400_000) },
    });
    return tx.payRule.create({
      data: {
        name: d.name,
        type: d.type,
        staffId,
        ...amount,
        paidTravel: d.paidTravel,
        mileageRateCents: Math.round(d.mileageRate * 100),
        effectiveFrom: from,
        createdById: user.id,
      },
    });
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "PayRule",
    entityId: rule.id,
    after: { staffId, type: d.type, rate: d.rate, effectiveFrom: d.effectiveFrom },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function addStaffNote(
  user: Actor,
  staffId: string,
  kind: "NOTE" | "WARNING" | "COMMENDATION",
  body: string,
  ctx: Ctx = {},
): Promise<StaffResult> {
  if (!can(user, "staff.edit") || !isId(staffId)) return DENIED;
  const text = String(body ?? "").trim();
  if (text.length < 3 || text.length > 2000)
    return { ok: false, error: "Write a note (3–2,000 characters)." };
  if (!["NOTE", "WARNING", "COMMENDATION"].includes(kind))
    return { ok: false, error: "Choose a type." };
  const n = await db.staffNote.create({ data: { staffId, kind, body: text, authorId: user.id } });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "StaffNote",
    entityId: n.id,
    after: { staffId, kind },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

/** Performance: ratings, inspections, punctuality, complaints, re-clean rate (last 180 days). */
export async function performance(staffId: string, now = new Date()) {
  const since = new Date(now.getTime() - 180 * 86_400_000);
  const [jobs, inspections, complaints, entries] = await Promise.all([
    db.job.findMany({
      where: {
        assignments: { some: { staffId } },
        status: { in: ["COMPLETED", "INVOICED", "PAID"] },
        completedAt: { gte: since },
      },
      select: {
        id: true,
        number: true,
        rating: true,
        ratingComment: true,
        windowStart: true,
        recleans: { select: { id: true } },
      },
    }),
    db.inspection.findMany({
      where: {
        job: { assignments: { some: { staffId } } },
        inspectedAt: { gte: since },
        deletedAt: null,
      },
      select: { score: true, inspectedAt: true },
    }),
    db.ticket.count({
      where: {
        staffId,
        createdAt: { gte: since },
        deletedAt: null,
        type: { in: ["COMPLAINT", "RECLEAN", "DAMAGE"] },
      },
    }),
    db.timeEntry.findMany({
      where: { staffId, clockInAt: { gte: since }, deletedAt: null, jobId: { not: null } },
      select: { clockInAt: true, job: { select: { windowStart: true } } },
    }),
  ]);
  const rated = jobs.filter((j) => j.rating != null);
  const onTime = entries.filter(
    (e) => e.job && e.clockInAt.getTime() <= e.job.windowStart.getTime() + 15 * 60_000,
  ).length;
  return {
    jobs: jobs.length,
    avgRating: rated.length
      ? Math.round((rated.reduce((s, j) => s + j.rating!, 0) / rated.length) * 10) / 10
      : null,
    ratings: rated.length,
    lowRatings: rated
      .filter((j) => j.rating! <= 3)
      .map((j) => ({ id: j.id, number: j.number, rating: j.rating!, comment: j.ratingComment })),
    inspectionAvg: inspections.length
      ? Math.round(inspections.reduce((s, i) => s + i.score, 0) / inspections.length)
      : null,
    inspections: inspections.length,
    punctualityPct: entries.length ? Math.round((onTime / entries.length) * 100) : null,
    checkIns: entries.length,
    complaints,
    recleanRatePct: jobs.length
      ? Math.round((jobs.filter((j) => j.recleans.length).length / jobs.length) * 1000) / 10
      : null,
  };
}
