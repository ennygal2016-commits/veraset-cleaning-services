/**
 * Staff app "Time & pay": the current pay period's estimated gross (payroll engine over every
 * closed entry, approved or not), this week's daily hours, entries with approval status, tips,
 * statements for approved/exported periods, time-off requests and the cleaner's availability.
 */
import "server-only";

import { db } from "@/server/db";
import { availabilitySchema } from "@/server/services/staff/profile";
import { getTimesheet, periodFor } from "@/server/services/payroll";
import { weekStartOf, workedMinutes } from "@/server/services/payroll-engine";
import { logAudit } from "@/server/services/audit";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";
import type { StaffResult } from "@/server/services/staff/time";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Minutes per Toronto day for Sun..Sat of the week containing `today` (open entries count to now). */
export function dailyMinutes(
  entries: { clockInAt: Date; clockOutAt: Date | null; breakMinutes: number }[],
  weekStart: string,
  now: Date,
) {
  const days = Array.from({ length: 7 }, (_, i) => ({ ymd: addDaysYmd(weekStart, i), minutes: 0 }));
  for (const e of entries) {
    const d = days.find((x) => x.ymd === torontoYmd(e.clockInAt));
    if (!d) continue;
    d.minutes += e.clockOutAt
      ? workedMinutes({ start: e.clockInAt, end: e.clockOutAt, breakMinutes: e.breakMinutes })
      : Math.max(0, Math.round((now.getTime() - e.clockInAt.getTime()) / 60_000));
  }
  return days;
}

export async function getMyPay(userId: string, now = new Date()) {
  const staff = await db.staff.findUnique({
    where: { userId },
    select: { id: true, employmentType: true },
  });
  if (!staff) return null;
  const today = torontoYmd(now);
  const weekStart = weekStartOf(today);
  const period = await periodFor(today);
  const [sheet, weekEntries, past, timeOff, availability] = await Promise.all([
    getTimesheet(period.id, { staffId: staff.id, estimate: true }),
    db.timeEntry.findMany({
      where: {
        staffId: staff.id,
        deletedAt: null,
        clockInAt: {
          gte: torontoMinuteToUtc(weekStart, 0),
          lt: torontoMinuteToUtc(addDaysYmd(weekStart, 7), 0),
        },
      },
      select: { clockInAt: true, clockOutAt: true, breakMinutes: true },
    }),
    db.payPeriod.findMany({
      where: {
        status: { in: ["APPROVED", "EXPORTED", "LOCKED", "PAID"] },
        timeEntries: { some: { staffId: staff.id, status: "APPROVED", deletedAt: null } },
      },
      orderBy: { startDate: "desc" },
      take: 6,
      select: { id: true, startDate: true, endDate: true, status: true },
    }),
    db.timeOffRequest.findMany({
      where: { staffId: staff.id, endsAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } },
      orderBy: { startsAt: "asc" },
      select: { id: true, startsAt: true, endsAt: true, reason: true, status: true },
    }),
    db.availability.findMany({
      where: { staffId: staff.id },
      orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
      select: { dayOfWeek: true, startMinute: true, endMinute: true },
    }),
  ]);
  const row = sheet?.rows[0] ?? null;
  return {
    employmentType: staff.employmentType,
    period: {
      id: period.id,
      start: ymd(period.startDate),
      end: ymd(period.endDate),
      status: period.status,
    },
    estimatedGrossCents: row?.pay?.totalCents ?? 0,
    lines: row?.pay?.lines.map((l) => ({ label: l.label, amountCents: l.amountCents })) ?? [],
    noPayRule: Boolean(row && !row.rule),
    tipsCents: row?.entries.reduce((s, e) => s + e.tipsCents, 0) ?? 0,
    periodMinutes: row?.entries.reduce((s, e) => s + (e.minutes ?? 0), 0) ?? 0,
    week: dailyMinutes(weekEntries, weekStart, now),
    entries: (row?.entries ?? [])
      .map((e) => ({
        id: e.id,
        day: torontoYmd(e.clockInAt),
        clockInAt: e.clockInAt.toISOString(),
        clockOutAt: e.clockOutAt?.toISOString() ?? null,
        minutes: e.minutes,
        status: e.status,
        tipsCents: e.tipsCents,
        job: e.job ? `J-${e.job.number} · ${e.job.client.displayName}` : null,
        editPending: Boolean(e.editRequestedAt),
      }))
      .reverse(),
    statements: past.map((p) => ({
      periodId: p.id,
      start: ymd(p.startDate),
      end: ymd(p.endDate),
      status: p.status,
    })),
    timeOff: timeOff.map((t) => ({
      ...t,
      startsAt: t.startsAt.toISOString(),
      endsAt: t.endsAt.toISOString(),
    })),
    availability,
  };
}
export type MyPay = NonNullable<Awaited<ReturnType<typeof getMyPay>>>;

/** Cleaners keep their own weekly availability current (dispatch uses it for conflicts). */
export async function setMyAvailability(userId: string, raw: unknown): Promise<StaffResult> {
  const staff = await db.staff.findUnique({ where: { userId }, select: { id: true } });
  if (!staff) return { ok: false, error: "No staff profile." };
  const parsed = availabilitySchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the availability." };
  await db.$transaction([
    db.availability.deleteMany({ where: { staffId: staff.id } }),
    db.availability.createMany({ data: parsed.data.map((b) => ({ ...b, staffId: staff.id })) }),
  ]);
  await logAudit({
    actor: { id: userId },
    action: "UPDATE",
    entity: "Staff",
    entityId: staff.id,
    after: { availability: parsed.data, via: "staff-app" },
  });
  return { ok: true };
}
