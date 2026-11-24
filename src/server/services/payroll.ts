/**
 * Pay periods: timesheets with flags, entry approval, manual edits (reason + a second person's
 * approval), period approval, and pay calculation (payroll-engine.ts) per staff member.
 * Periods are 14 days starting on a Sunday, so ESA work weeks never straddle two periods.
 */
import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "./pricing-time";
import {
  calculatePay,
  minutesPay,
  weekStartOf,
  workedMinutes,
  type PayResult,
  type PayRuleInput,
  type WorkEntry,
} from "./payroll-engine";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type PayrollResult<T = object> =
  ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string> };

const isId = (v: string) => z.uuid().safeParse(v).success;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const LOCKED = ["EXPORTED", "LOCKED", "PAID"];
export const NEAR_OVERTIME_MINUTES = 40 * 60;
const VACATION_PAY_BPS = 400; // ESA minimum 4% (2 weeks); used for the public holiday pay base

export async function geofenceRadius() {
  const row = await db.setting.findUnique({ where: { key: "staff.geofence" } });
  const r = Number((row?.value as { radiusMeters?: unknown } | null)?.radiusMeters);
  return Number.isFinite(r) && r > 0 ? r : 150;
}

/** Period containing `day` (creates it, aligned to existing 14-day Sunday periods, if missing). */
export async function periodFor(day: string) {
  const at = new Date(`${day}T00:00:00Z`);
  const found = await db.payPeriod.findFirst({
    where: { startDate: { lte: at }, endDate: { gte: at } },
  });
  if (found) return found;
  const anchor = await db.payPeriod.findFirst({ orderBy: { startDate: "desc" } });
  let start = anchor ? ymd(anchor.startDate) : weekStartOf(day);
  while (start > day) start = addDaysYmd(start, -14);
  while (addDaysYmd(start, 13) < day) start = addDaysYmd(start, 14);
  return db.payPeriod.upsert({
    where: {
      startDate_endDate: {
        startDate: new Date(`${start}T00:00:00Z`),
        endDate: new Date(`${addDaysYmd(start, 13)}T00:00:00Z`),
      },
    },
    create: {
      startDate: new Date(`${start}T00:00:00Z`),
      endDate: new Date(`${addDaysYmd(start, 13)}T00:00:00Z`),
    },
    update: {},
  });
}

const entrySelect = {
  id: true,
  staffId: true,
  jobId: true,
  clockInAt: true,
  clockOutAt: true,
  breakMinutes: true,
  travelMinutes: true,
  mileageKm: true,
  tipsCents: true,
  clockInDistanceM: true,
  clockOutDistanceM: true,
  method: true,
  status: true,
  correctionReason: true,
  manuallyEdited: true,
  editClockInAt: true,
  editClockOutAt: true,
  editBreakMinutes: true,
  editReason: true,
  editRequestedById: true,
  editRequestedAt: true,
  job: {
    select: {
      number: true,
      subtotalCents: true,
      discountCents: true,
      surchargeCents: true,
      teamSize: true,
      client: { select: { displayName: true } },
    },
  },
} satisfies Prisma.TimeEntrySelect;
type EntryRow = Prisma.TimeEntryGetPayload<{ select: typeof entrySelect }>;

export type EntryFlag =
  "missing_checkout" | "manual_edit" | "edit_pending" | "geofence" | "near_overtime" | "overtime";

export function entryFlags(
  e: Pick<
    EntryRow,
    | "clockOutAt"
    | "manuallyEdited"
    | "method"
    | "editRequestedAt"
    | "clockInDistanceM"
    | "clockOutDistanceM"
  >,
  radius: number,
): EntryFlag[] {
  const f: EntryFlag[] = [];
  if (!e.clockOutAt) f.push("missing_checkout");
  if (e.manuallyEdited || e.method !== "APP_GEOFENCE") f.push("manual_edit");
  if (e.editRequestedAt) f.push("edit_pending");
  if ((e.clockInDistanceM ?? 0) > radius || (e.clockOutDistanceM ?? 0) > radius) f.push("geofence");
  return f;
}

function toWork(e: EntryRow): WorkEntry | null {
  if (!e.clockOutAt) return null;
  return {
    id: e.id,
    ymd: torontoYmd(e.clockInAt),
    start: e.clockInAt,
    end: e.clockOutAt,
    breakMinutes: e.breakMinutes,
    travelMinutes: e.travelMinutes,
    mileageKm: e.mileageKm,
    tipsCents: e.tipsCents,
    jobId: e.jobId,
    jobPreTaxCents: e.job ? e.job.subtotalCents - e.job.discountCents + e.job.surchargeCents : null,
    teamSize: e.job?.teamSize ?? 1,
  };
}

/** Effective pay rule: the staff member's own rule valid on `day`, else their default rule. */
async function ruleFor(
  staff: { id: string; defaultPayRuleId: string | null },
  day: string,
): Promise<(PayRuleInput & { name: string }) | null> {
  const at = new Date(`${day}T00:00:00Z`);
  const own = await db.payRule.findFirst({
    where: {
      staffId: staff.id,
      deletedAt: null,
      effectiveFrom: { lte: at },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: at } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });
  const r =
    own ??
    (staff.defaultPayRuleId
      ? await db.payRule.findUnique({ where: { id: staff.defaultPayRuleId } })
      : null);
  return r
    ? {
        name: r.name,
        type: r.type,
        hourlyRateCents: r.hourlyRateCents,
        perJobCents: r.perJobCents,
        percentBps: r.percentBps,
        overtimeAfterMinutes: r.overtimeAfterMinutes,
        overtimeMultiplierBps: r.overtimeMultiplierBps,
        paidTravel: r.paidTravel,
        mileageRateCents: r.mileageRateCents,
      }
    : null;
}

/** Regular wages + 4% vacation pay in the 4 work weeks before the holiday's week (ESA PH pay base). */
async function holidayBase(staffId: string, rule: PayRuleInput, holidayYmd: string) {
  const weekStart = weekStartOf(holidayYmd);
  const from = torontoMinuteToUtc(addDaysYmd(weekStart, -28), 0);
  const to = torontoMinuteToUtc(weekStart, 0);
  const rows = await db.timeEntry.findMany({
    where: {
      staffId,
      deletedAt: null,
      status: "APPROVED",
      clockInAt: { gte: from, lt: to },
      clockOutAt: { not: null },
    },
    select: entrySelect,
  });
  const work = rows.map(toWork).filter((x): x is WorkEntry => Boolean(x));
  const wages =
    rule.type === "HOURLY"
      ? work.reduce((s, w) => s + minutesPay(rule.hourlyRateCents ?? 0, workedMinutes(w)), 0)
      : calculatePay({ employmentType: "EMPLOYEE", rule, entries: work, holidays: [] })
          .lines.filter((l) => l.code === "PER_JOB" || l.code === "PERCENT")
          .reduce((s, l) => s + l.amountCents, 0);
  return wages + Math.floor((wages * VACATION_PAY_BPS + 5000) / 10000);
}

export async function getPeriod(periodId: string) {
  if (!isId(periodId)) return null;
  return db.payPeriod.findUnique({
    where: { id: periodId },
    include: { exports: { orderBy: { createdAt: "desc" } }, adjustments: true },
  });
}

export async function listPeriods() {
  const periods = await db.payPeriod.findMany({
    orderBy: { startDate: "desc" },
    take: 26,
    include: { _count: { select: { timeEntries: true } } },
  });
  return periods;
}

/**
 * Timesheet for a period: per staff entries, weekly minutes, flags and (for approved entries) pay.
 * `staffId` limits it to one person; `estimate` prices every closed entry, approved or not
 * (the staff app's "estimated gross").
 */
export async function getTimesheet(
  periodId: string,
  opts: { staffId?: string; estimate?: boolean } = {},
) {
  const period = await getPeriod(periodId);
  if (!period) return null;
  const from = torontoMinuteToUtc(ymd(period.startDate), 0);
  const to = torontoMinuteToUtc(addDaysYmd(ymd(period.endDate), 1), 0);
  const [entries, radius, holidays] = await Promise.all([
    db.timeEntry.findMany({
      where: {
        deletedAt: null,
        clockInAt: { gte: from, lt: to },
        ...(opts.staffId ? { staffId: opts.staffId } : {}),
      },
      select: entrySelect,
      orderBy: { clockInAt: "asc" },
    }),
    geofenceRadius(),
    db.holiday.findMany({
      where: {
        province: "ON",
        isStatutory: true,
        date: { gte: period.startDate, lte: period.endDate },
      },
      orderBy: { date: "asc" },
    }),
  ]);
  const staffIds = [
    ...new Set([...entries.map((e) => e.staffId), ...period.adjustments.map((a) => a.staffId)]),
  ].filter((id) => !opts.staffId || id === opts.staffId);
  const staff = await db.staff.findMany({
    where: { id: { in: staffIds } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      employeeNumber: true,
      employmentType: true,
      defaultPayRuleId: true,
    },
  });
  const rows = [];
  for (const s of staff.sort((a, b) => a.lastName.localeCompare(b.lastName))) {
    const mine = entries.filter((e) => e.staffId === s.id);
    const rule = await ruleFor(s, ymd(period.startDate));
    const approved = mine
      .filter((e) => e.status === "APPROVED")
      .map(toWork)
      .filter((x): x is WorkEntry => Boolean(x));
    const all = mine.map(toWork).filter((x): x is WorkEntry => Boolean(x));
    const weekMinutes = new Map<string, number>();
    for (const w of all)
      weekMinutes.set(
        weekStartOf(w.ymd),
        (weekMinutes.get(weekStartOf(w.ymd)) ?? 0) +
          workedMinutes(w) +
          (rule?.paidTravel ? w.travelMinutes : 0),
      );
    const hol =
      rule && s.employmentType === "EMPLOYEE"
        ? await Promise.all(
            holidays.map(async (h) => ({
              ymd: ymd(h.date),
              name: h.name,
              baseCents: await holidayBase(s.id, rule, ymd(h.date)),
            })),
          )
        : [];
    const pay: PayResult | null = rule
      ? calculatePay({
          employmentType: s.employmentType,
          rule,
          entries: opts.estimate
            ? mine
                .filter((e) => e.status !== "REJECTED")
                .map(toWork)
                .filter((x): x is WorkEntry => Boolean(x))
            : approved,
          holidays: hol,
          adjustments: period.adjustments
            .filter((a) => a.staffId === s.id)
            .map((a) => ({ kind: a.kind, amountCents: a.amountCents, note: a.note })),
        })
      : null;
    const flags = new Set<EntryFlag>();
    const entryRows = mine.map((e) => {
      const f = entryFlags(e, radius);
      f.forEach((x) => flags.add(x));
      return {
        ...e,
        flags: f,
        minutes: e.clockOutAt
          ? workedMinutes({ start: e.clockInAt, end: e.clockOutAt, breakMinutes: e.breakMinutes })
          : null,
      };
    });
    for (const m of weekMinutes.values()) {
      if (m > 44 * 60) flags.add("overtime");
      else if (m >= NEAR_OVERTIME_MINUTES) flags.add("near_overtime");
    }
    rows.push({
      staff: s,
      name: `${s.preferredName ?? s.firstName} ${s.lastName}`,
      rule,
      entries: entryRows,
      weeks: [...weekMinutes.entries()]
        .sort()
        .map(([weekStart, minutes]) => ({ weekStart, minutes })),
      flags: [...flags],
      pending: mine.filter((e) => e.status !== "APPROVED" && e.status !== "REJECTED").length,
      pay,
    });
  }
  return { period, rows, holidays, radius };
}
export type Timesheet = NonNullable<Awaited<ReturnType<typeof getTimesheet>>>;

async function editablePeriodFor(entryClockIn: Date) {
  const p = await db.payPeriod.findFirst({
    where: {
      startDate: { lte: new Date(`${torontoYmd(entryClockIn)}T00:00:00Z`) },
      endDate: { gte: new Date(`${torontoYmd(entryClockIn)}T00:00:00Z`) },
    },
  });
  return !p || !LOCKED.includes(p.status) ? p : null;
}

/** Approve submitted entries (all staff, or one) — entries missing a check-out or with a pending edit are skipped. */
export async function approveEntries(
  user: Actor,
  periodId: string,
  staffId: string | null,
  ctx: Ctx = {},
): Promise<PayrollResult<{ approved: number; skipped: number }>> {
  if (!can(user, "timesheets.edit"))
    return { ok: false, error: "You don't have permission to approve timesheets." };
  const period = await getPeriod(periodId);
  if (!period) return { ok: false, error: "Pay period not found." };
  if (period.status !== "OPEN") return { ok: false, error: "This pay period is no longer open." };
  const from = torontoMinuteToUtc(ymd(period.startDate), 0);
  const to = torontoMinuteToUtc(addDaysYmd(ymd(period.endDate), 1), 0);
  const where: Prisma.TimeEntryWhereInput = {
    deletedAt: null,
    clockInAt: { gte: from, lt: to },
    status: { in: ["OPEN", "SUBMITTED"] },
    ...(staffId && isId(staffId) ? { staffId } : {}),
  };
  const candidates = await db.timeEntry.findMany({
    where,
    select: { id: true, clockOutAt: true, editRequestedAt: true },
  });
  const ok = candidates.filter((e) => e.clockOutAt && !e.editRequestedAt).map((e) => e.id);
  const { count } = await db.timeEntry.updateMany({
    where: { id: { in: ok } },
    data: {
      status: "APPROVED",
      approvedById: user.id,
      approvedAt: ctx.now ?? new Date(),
      payPeriodId: periodId,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "PayPeriod",
    entityId: periodId,
    after: {
      approvedEntries: count,
      staffId: staffId ?? "all",
      skipped: candidates.length - ok.length,
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, approved: count, skipped: candidates.length - ok.length };
}

export const editSchema = z
  .object({
    clockInAt: z.coerce.date(),
    clockOutAt: z.coerce.date(),
    breakMinutes: z.coerce.number().int().min(0).max(240),
    reason: z.string().trim().min(5, "Explain the change (5+ characters)").max(300),
  })
  .refine((d) => d.clockOutAt > d.clockInAt, {
    message: "Check-out must be after check-in",
    path: ["clockOutAt"],
  })
  .refine((d) => d.clockOutAt.getTime() - d.clockInAt.getTime() <= 16 * 3_600_000, {
    message: "An entry can't be longer than 16 hours",
    path: ["clockOutAt"],
  });

/** Request a manual correction; it applies only once someone else approves it. */
export async function requestEdit(
  user: Actor,
  entryId: string,
  raw: z.input<typeof editSchema>,
  ctx: Ctx = {},
): Promise<PayrollResult> {
  if (!can(user, "timesheets.edit") || !isId(entryId))
    return { ok: false, error: "You don't have permission to edit timesheets." };
  const parsed = editSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check the times.",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const e = await db.timeEntry.findFirst({ where: { id: entryId, deletedAt: null } });
  if (!e) return { ok: false, error: "Time entry not found." };
  if (!(await editablePeriodFor(e.clockInAt)))
    return { ok: false, error: "This pay period is locked." };
  const d = parsed.data;
  await db.timeEntry.update({
    where: { id: entryId },
    data: {
      editClockInAt: d.clockInAt,
      editClockOutAt: d.clockOutAt,
      editBreakMinutes: d.breakMinutes,
      editReason: d.reason,
      editRequestedById: user.id,
      editRequestedAt: ctx.now ?? new Date(),
      status: e.status === "APPROVED" ? "SUBMITTED" : e.status,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "TimeEntry",
    entityId: entryId,
    before: { clockInAt: e.clockInAt, clockOutAt: e.clockOutAt, breakMinutes: e.breakMinutes },
    after: {
      requestedEdit: {
        clockInAt: d.clockInAt,
        clockOutAt: d.clockOutAt,
        breakMinutes: d.breakMinutes,
      },
    },
    reason: d.reason,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function decideEdit(
  user: Actor,
  entryId: string,
  approve: boolean,
  ctx: Ctx = {},
): Promise<PayrollResult> {
  if (!can(user, "timesheets.edit") || !isId(entryId))
    return { ok: false, error: "You don't have permission to approve edits." };
  const e = await db.timeEntry.findFirst({
    where: { id: entryId, deletedAt: null, editRequestedAt: { not: null } },
  });
  if (!e) return { ok: false, error: "No edit is waiting on this entry." };
  if (approve && e.editRequestedById === user.id && !user.permissions.has("settings.manage"))
    return {
      ok: false,
      error: "Someone other than the person who requested the edit must approve it.",
    };
  if (!(await editablePeriodFor(e.clockInAt)))
    return { ok: false, error: "This pay period is locked." };
  const clear = {
    editClockInAt: null,
    editClockOutAt: null,
    editBreakMinutes: null,
    editReason: null,
    editRequestedById: null,
    editRequestedAt: null,
  };
  await db.timeEntry.update({
    where: { id: entryId },
    data: approve
      ? {
          ...clear,
          clockInAt: e.editClockInAt!,
          clockOutAt: e.editClockOutAt,
          breakMinutes: e.editBreakMinutes ?? e.breakMinutes,
          correctionReason: e.editReason,
          manuallyEdited: true,
          method: "ADMIN_CORRECTION",
          status: "SUBMITTED",
        }
      : clear,
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "TimeEntry",
    entityId: entryId,
    before: { clockInAt: e.clockInAt, clockOutAt: e.clockOutAt, breakMinutes: e.breakMinutes },
    after: approve
      ? {
          clockInAt: e.editClockInAt,
          clockOutAt: e.editClockOutAt,
          breakMinutes: e.editBreakMinutes,
          editApproved: true,
          requestedBy: e.editRequestedById,
        }
      : { editRejected: true },
    reason: e.editReason ?? undefined,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export const adjustmentSchema = z.object({
  staffId: z.uuid(),
  kind: z.enum(["BONUS", "REIMBURSEMENT", "DEDUCTION"]),
  amount: z.coerce.number().positive("Enter an amount").max(100_000),
  note: z.string().trim().min(2, "Add a note").max(200),
});

export async function addAdjustment(
  user: Actor,
  periodId: string,
  raw: z.input<typeof adjustmentSchema>,
  ctx: Ctx = {},
): Promise<PayrollResult> {
  if (!can(user, "timesheets.edit") || !isId(periodId))
    return { ok: false, error: "You don't have permission to change pay." };
  const parsed = adjustmentSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the adjustment." };
  const period = await getPeriod(periodId);
  if (!period || period.status !== "OPEN")
    return { ok: false, error: "Adjustments can only be added to an open pay period." };
  const a = await db.payAdjustment.create({
    data: {
      payPeriodId: periodId,
      staffId: parsed.data.staffId,
      kind: parsed.data.kind,
      amountCents: Math.round(parsed.data.amount * 100),
      note: parsed.data.note,
      createdById: user.id,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "PayAdjustment",
    entityId: a.id,
    after: { periodId, staffId: a.staffId, kind: a.kind, amountCents: a.amountCents },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

/** All entries approved (none open, none missing a check-out, no pending edits) → APPROVED. */
export async function approvePeriod(
  user: Actor,
  periodId: string,
  ctx: Ctx = {},
): Promise<PayrollResult> {
  if (!can(user, "timesheets.edit"))
    return { ok: false, error: "You don't have permission to approve pay periods." };
  const sheet = await getTimesheet(periodId);
  if (!sheet) return { ok: false, error: "Pay period not found." };
  if (sheet.period.status !== "OPEN")
    return { ok: false, error: `This pay period is already ${sheet.period.status.toLowerCase()}.` };
  if (ymd(sheet.period.endDate) >= torontoYmd(ctx.now ?? new Date()))
    return { ok: false, error: "The pay period hasn't ended yet." };
  const blocking = sheet.rows.flatMap((r) =>
    r.entries
      .filter((e) => e.status !== "APPROVED" && e.status !== "REJECTED")
      .map((e) => `${r.name} (${torontoYmd(e.clockInAt)})`),
  );
  if (blocking.length)
    return {
      ok: false,
      error: `${blocking.length} time entr${blocking.length === 1 ? "y is" : "ies are"} not approved yet: ${blocking.slice(0, 4).join(", ")}${blocking.length > 4 ? "…" : ""}`,
    };
  await db.payPeriod.update({
    where: { id: periodId },
    data: { status: "APPROVED", approvedAt: ctx.now ?? new Date(), approvedById: user.id },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "PayPeriod",
    entityId: periodId,
    before: { status: "OPEN" },
    after: {
      status: "APPROVED",
      staff: sheet.rows.length,
      grossCents: sheet.rows.reduce((s, r) => s + (r.pay?.grossCents ?? 0), 0),
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function reopenPeriod(
  user: Actor,
  periodId: string,
  reason: string,
  ctx: Ctx = {},
): Promise<PayrollResult> {
  if (!can(user, "payroll.export"))
    return { ok: false, error: "You don't have permission to reopen pay periods." };
  const p = await getPeriod(periodId);
  if (!p || p.status !== "APPROVED")
    return { ok: false, error: "Only approved (not yet exported) periods can be reopened." };
  if (reason.trim().length < 3) return { ok: false, error: "Give a reason." };
  await db.payPeriod.update({
    where: { id: periodId },
    data: { status: "OPEN", approvedAt: null, approvedById: null },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "PayPeriod",
    entityId: periodId,
    before: { status: "APPROVED" },
    after: { status: "OPEN" },
    reason,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}
