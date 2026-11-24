/**
 * Loads what the conflict engine and the dispatch board need from the DB: jobs with their
 * *effective* times (draft time if any, else published), active staff with availability, time off,
 * client preferences and weekly load, and turns them into scheduling.ts contexts.
 */
import "server-only";

import type { Prisma } from "@prisma/client";

import { OCCUPYING } from "@/lib/job-status";
import { db } from "@/server/db";

import { mondayOf } from "./dashboard-periods";
import { addDaysYmd, torontoMinuteToUtc } from "./pricing-time";
import {
  checkAssignment,
  torontoParts,
  type Conflict,
  type SlotJob,
  type StaffContext,
  type TravelLookup,
} from "./scheduling";
import { buildTravelLookup, placeOf } from "./scheduling-travel";

export const dayStart = (ymd: string) => torontoMinuteToUtc(ymd, 0);

const jobSelect = {
  id: true,
  number: true,
  status: true,
  clientId: true,
  windowStart: true,
  windowEnd: true,
  estimatedMinutes: true,
  pendingWindowStart: true,
  pendingWindowEnd: true,
  pendingMinutes: true,
  teamSize: true,
  openShift: true,
  isReclean: true,
  planId: true,
  serviceDate: true,
  client: { select: { displayName: true } },
  service: { select: { name: true, requiredSkill: true } },
  property: {
    select: {
      id: true,
      line1: true,
      city: true,
      latitude: true,
      longitude: true,
      fsa: true,
      zoneId: true,
    },
  },
  assignments: {
    select: {
      id: true,
      staffId: true,
      draft: true,
      publishedAt: true,
      acknowledgedAt: true,
      overrideReason: true,
    },
  },
} satisfies Prisma.JobSelect;
type JobRow = Prisma.JobGetPayload<{ select: typeof jobSelect }>;

export function effective(
  j: Pick<
    JobRow,
    | "windowStart"
    | "windowEnd"
    | "estimatedMinutes"
    | "pendingWindowStart"
    | "pendingWindowEnd"
    | "pendingMinutes"
  >,
) {
  const start = j.pendingWindowStart ?? j.windowStart;
  return {
    start,
    windowEnd: j.pendingWindowEnd ?? j.windowEnd,
    minutes: j.pendingMinutes ?? j.estimatedMinutes,
  };
}

export function toSlot(j: JobRow): SlotJob {
  const e = effective(j);
  return {
    id: j.id,
    start: e.start,
    minutes: e.minutes,
    clientId: j.clientId,
    requiredSkill: j.service.requiredSkill,
    zoneId: j.property.zoneId,
    place: placeOf(j.property),
    teamSize: j.teamSize,
  };
}

/** Jobs whose effective start falls in [from, to). Cancelled / no-access are excluded. */
export async function loadJobs(from: Date, to: Date, extra: Prisma.JobWhereInput = {}) {
  const rows = await db.job.findMany({
    where: {
      AND: [
        { status: { in: [...OCCUPYING] } },
        {
          OR: [
            { windowStart: { gte: from, lt: to } },
            { pendingWindowStart: { gte: from, lt: to } },
          ],
        },
        extra,
      ],
    },
    select: jobSelect,
    orderBy: { windowStart: "asc" },
  });
  return rows.filter((j) => {
    const s = effective(j).start;
    return s >= from && s < to;
  });
}
export type LoadedJob = Awaited<ReturnType<typeof loadJobs>>[number];

/** Active cleaners (and team leads) with what scheduling needs. */
export async function loadStaff(ids?: string[]) {
  return db.staff.findMany({
    where: { status: "ACTIVE", deletedAt: null, ...(ids ? { id: { in: ids } } : {}) },
    orderBy: [{ firstName: "asc" }],
    select: {
      id: true,
      userId: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      skills: true,
      maxHoursPerWeek: true,
      zones: { select: { id: true } },
      teams: { select: { isLead: true, team: { select: { id: true, name: true, color: true } } } },
      availability: {
        select: {
          dayOfWeek: true,
          startMinute: true,
          endMinute: true,
          effectiveFrom: true,
          effectiveTo: true,
        },
      },
    },
  });
}
export type LoadedStaff = Awaited<ReturnType<typeof loadStaff>>[number];
export const staffName = (s: Pick<LoadedStaff, "firstName" | "lastName" | "preferredName">) =>
  `${s.preferredName ?? s.firstName} ${s.lastName}`;

export async function schedulingSettings() {
  const row = await db.setting.findUnique({ where: { key: "booking" } });
  const b = (row?.value ?? {}) as { maxDailyHours?: number; travelBufferMinutes?: number };
  return {
    maxMinutesPerDay: (b.maxDailyHours ?? 8) * 60,
    bufferMinutes: b.travelBufferMinutes ?? 15,
  };
}

/**
 * Staff contexts for checking jobs that start on `ymd`: that week's jobs (Mon–Sun), time off, the
 * day's availability and client preferences. `exclude` = job being checked (it isn't "other work").
 */
export async function staffContexts(
  ymd: string,
  opts: { staffIds?: string[]; excludeJobIds?: string[] } = {},
) {
  const monday = mondayOf(ymd);
  const [staff, weekJobs, settings] = await Promise.all([
    loadStaff(opts.staffIds),
    loadJobs(dayStart(monday), dayStart(addDaysYmd(monday, 7))),
    schedulingSettings(),
  ]);
  const ids = staff.map((s) => s.id);
  const [timeOff, prefs] = await Promise.all([
    db.timeOffRequest.findMany({
      where: {
        staffId: { in: ids },
        status: { in: ["APPROVED", "PENDING"] },
        startsAt: { lt: dayStart(addDaysYmd(monday, 7)) },
        endsAt: { gt: dayStart(monday) },
      },
    }),
    db.cleanerPreference.findMany({
      where: { staffId: { in: ids } },
      select: { staffId: true, clientId: true, kind: true },
    }),
  ]);
  const exclude = new Set(opts.excludeJobIds ?? []);
  const dayDate = new Date(`${ymd}T12:00:00Z`);
  const contexts = new Map<string, StaffContext>();
  for (const s of staff) {
    const mine = weekJobs
      .filter(
        (j) =>
          !exclude.has(j.id) &&
          j.assignments.some((a) => a.staffId === s.id && a.draft !== "REMOVE"),
      )
      .map(toSlot);
    contexts.set(s.id, {
      id: s.id,
      name: staffName(s),
      skills: s.skills,
      zoneIds: s.zones.map((z) => z.id),
      maxMinutesPerDay: settings.maxMinutesPerDay,
      maxMinutesPerWeek: s.maxHoursPerWeek * 60,
      availability: s.availability.filter(
        (a) =>
          (!a.effectiveFrom || a.effectiveFrom <= dayDate) &&
          (!a.effectiveTo || a.effectiveTo >= dayDate),
      ),
      timeOff: timeOff
        .filter((t) => t.staffId === s.id)
        .map((t) => ({ start: t.startsAt, end: t.endsAt, approved: t.status === "APPROVED" })),
      jobs: mine,
      weekMinutes: mine.reduce((sum, j) => sum + j.minutes, 0),
      blockedClientIds: prefs
        .filter((p) => p.staffId === s.id && p.kind === "BLOCKED")
        .map((p) => p.clientId),
      preferredClientIds: prefs
        .filter((p) => p.staffId === s.id && p.kind === "PREFERRED")
        .map((p) => p.clientId),
    });
  }
  return { staff, contexts, weekJobs, settings };
}

/** Week minutes counted in StaffContext include other days of the week; contexts are per check day. */
export async function travelFor(jobs: SlotJob[]): Promise<TravelLookup> {
  return buildTravelLookup(jobs.map((j) => j.place));
}

/** Conflicts for putting `staffId` on `jobId` (optionally at a new time/length). */
export async function conflictsFor(
  jobId: string,
  staffId: string,
  at?: { start: Date; minutes: number },
): Promise<Conflict[]> {
  const job = await db.job.findUnique({ where: { id: jobId }, select: jobSelect });
  if (!job) return [];
  const slot = { ...toSlot(job), ...(at ? { start: at.start, minutes: at.minutes } : {}) };
  const { contexts, settings } = await staffContexts(torontoParts(slot.start).ymd, {
    staffIds: [staffId],
    excludeJobIds: [jobId],
  });
  const ctx = contexts.get(staffId);
  if (!ctx)
    return [
      { type: "outside_availability", severity: "error", message: "That cleaner isn't active." },
    ];
  const travel = await travelFor([slot, ...ctx.jobs]);
  return checkAssignment(slot, ctx, { travel, bufferMinutes: settings.bufferMinutes });
}
