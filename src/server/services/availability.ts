/**
 * Availability service: loads settings, qualified staff, time off and the day's jobs, then runs the
 * pure slot finder (availability-engine.ts). Planned job occupancy = [windowStart, + estimatedMinutes].
 */
import "server-only";

import type { JobStatus, Prisma } from "@prisma/client";

import { db } from "@/server/db";

import { computeSlots, type DemandBlock, type Slot, type StaffDay } from "./availability-engine";
import { addDaysYmd, torontoMinuteToUtc, ymdDayOfWeek } from "./pricing-time";

type Tx = Prisma.TransactionClient | typeof db;

/** Jobs that hold staff time. Drafts are tentative; cancelled jobs free the slot. */
export const ACTIVE_JOB_STATUSES: JobStatus[] = [
  "REQUESTED",
  "CONFIRMED",
  "SCHEDULED",
  "EN_ROUTE",
  "IN_PROGRESS",
  "COMPLETED",
];

export type BookingSettings = {
  windowMinutes: number;
  stepMinutes: number;
  leadTimeMinutes: number;
  bufferMinutes: number;
  maxDailyMinutes: number;
};

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export async function bookingSettings(
  tx: Tx = db,
): Promise<BookingSettings & { hours: Record<string, [number, number] | null> }> {
  const rows = await tx.setting.findMany({ where: { key: { in: ["booking", "company.hours"] } } });
  const get = (k: string) =>
    (rows.find((r) => r.key === k)?.value ?? {}) as Record<string, unknown>;
  const b = get("booking");
  const num = (v: unknown, d: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d;
  return {
    windowMinutes: num(b.arrivalWindowMinutes, 120),
    stepMinutes: Math.max(15, num(b.windowStepMinutes, 60)),
    leadTimeMinutes: num(b.leadTimeHours, 24) * 60,
    bufferMinutes: num(b.travelBufferMinutes, 30),
    maxDailyMinutes: num(b.maxDailyHours, 8) * 60,
    hours: get("company.hours") as Record<string, [number, number] | null>,
  };
}

export type SlotQuery = {
  zoneId: string;
  /** Toronto calendar day, yyyy-MM-dd */
  date: string;
  durationMinutes: number;
  teamSize: number;
  requiredSkill?: string | null;
  /** Rescheduling: ignore the job being moved so it doesn't block its own new window. */
  excludeJobId?: string;
  now?: Date;
  tx?: Tx;
};

/** 2-hour arrival windows on `date` where `teamSize` qualified cleaners are free. */
export async function getSlots(q: SlotQuery): Promise<Slot[]> {
  const tx = q.tx ?? db;
  const settings = await bookingSettings(tx);
  return slotsForDay(q, settings, tx);
}

/** Slot counts for a strip of days (the wizard's 7-day picker). */
export async function getSlotStrip(q: Omit<SlotQuery, "date"> & { from: string; days?: number }) {
  const tx = q.tx ?? db;
  const settings = await bookingSettings(tx);
  const days = Array.from({ length: q.days ?? 7 }, (_, i) => addDaysYmd(q.from, i));
  return Promise.all(
    days.map(async (date) => ({ date, slots: await slotsForDay({ ...q, date }, settings, tx) })),
  );
}

async function slotsForDay(
  q: SlotQuery,
  s: Awaited<ReturnType<typeof bookingSettings>>,
  tx: Tx,
): Promise<Slot[]> {
  const serviceDate = new Date(`${q.date}T00:00:00Z`);
  const dayStart = torontoMinuteToUtc(q.date, 0);
  const dayEnd = torontoMinuteToUtc(addDaysYmd(q.date, 1), 0);
  const dow = ymdDayOfWeek(q.date);
  const span = s.hours[DAY_KEYS[dow]!];

  const [closure, zone, staff, jobs] = await Promise.all([
    tx.holiday.findFirst({ where: { date: serviceDate, closed: true } }),
    tx.serviceZone.findUnique({ where: { id: q.zoneId }, select: { capacityPerSlot: true } }),
    tx.staff.findMany({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        zones: { some: { id: q.zoneId } },
        ...(q.requiredSkill ? { skills: { has: q.requiredSkill } } : {}),
      },
      select: {
        id: true,
        availability: {
          where: {
            dayOfWeek: dow,
            AND: [
              { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: serviceDate } }] },
              { OR: [{ effectiveTo: null }, { effectiveTo: { gte: serviceDate } }] },
            ],
          },
        },
        timeOff: {
          where: { status: "APPROVED", startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } },
        },
      },
    }),
    tx.job.findMany({
      where: {
        serviceDate,
        status: { in: ACTIVE_JOB_STATUSES },
        deletedAt: null,
        ...(q.excludeJobId ? { id: { not: q.excludeJobId } } : {}),
      },
      select: {
        windowStart: true,
        estimatedMinutes: true,
        teamSize: true,
        property: { select: { zoneId: true } },
        assignments: { where: { status: { not: "DECLINED" } }, select: { staffId: true } },
      },
    }),
  ]);
  if (closure || !span) return [];

  const occupancy = (j: (typeof jobs)[number]) => ({
    start: j.windowStart.getTime(),
    end: j.windowStart.getTime() + j.estimatedMinutes * 60_000,
  });
  const busyByStaff = new Map<string, { start: number; end: number }[]>();
  const bookedByStaff = new Map<string, number>();
  for (const j of jobs) {
    for (const a of j.assignments) {
      busyByStaff.set(a.staffId, [...(busyByStaff.get(a.staffId) ?? []), occupancy(j)]);
      bookedByStaff.set(a.staffId, (bookedByStaff.get(a.staffId) ?? 0) + j.estimatedMinutes);
    }
  }
  const inZone = jobs.filter((j) => j.property.zoneId === q.zoneId);
  const unassigned: DemandBlock[] = inZone
    .filter((j) => j.assignments.length === 0)
    .map((j) => ({ ...occupancy(j), cleaners: j.teamSize }));
  const zoneLoad: DemandBlock[] = inZone.map((j) => ({
    ...occupancy(j),
    cleaners: Math.max(j.teamSize, j.assignments.length),
  }));

  const staffDays: StaffDay[] = staff.map((st) => ({
    id: st.id,
    available: st.availability.map((a) => ({
      start: torontoMinuteToUtc(q.date, a.startMinute).getTime(),
      end: torontoMinuteToUtc(q.date, a.endMinute).getTime(),
    })),
    timeOff: st.timeOff.map((t) => ({ start: t.startsAt.getTime(), end: t.endsAt.getTime() })),
    busy: busyByStaff.get(st.id) ?? [],
    bookedMinutes: bookedByStaff.get(st.id) ?? 0,
  }));

  return computeSlots({
    ymd: q.date,
    hours: { open: span[0], close: span[1] },
    windowMinutes: s.windowMinutes,
    stepMinutes: s.stepMinutes,
    durationMinutes: q.durationMinutes,
    teamSize: q.teamSize,
    bufferMinutes: s.bufferMinutes,
    maxDailyMinutes: s.maxDailyMinutes,
    leadTimeMinutes: s.leadTimeMinutes,
    now: q.now ?? new Date(),
    staff: staffDays,
    unassigned,
    zoneLoad,
    zoneCapacity: zone?.capacityPerSlot ?? null,
  });
}
