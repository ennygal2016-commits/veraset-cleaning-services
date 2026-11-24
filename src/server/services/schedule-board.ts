/**
 * Dispatch board reads (plain JSON for client components): day timeline rows with conflicts, time
 * off and availability; the unassigned queue with suggested assignees; week grid; month counts;
 * map pins and per-cleaner routes.
 */
import "server-only";

import { db } from "@/server/db";

import { mondayOf } from "./dashboard-periods";
import { draftCount } from "./dispatch";
import { addDaysYmd } from "./pricing-time";
import { checkAssignment, rankCandidates, torontoParts, type Conflict } from "./scheduling";
import {
  dayStart,
  effective,
  loadJobs,
  staffContexts,
  staffName,
  toSlot,
  travelFor,
  type LoadedJob,
} from "./scheduling-data";

export const BOARD_START_MIN = 7 * 60;
export const BOARD_END_MIN = 19 * 60;

export type BoardJob = {
  id: string;
  number: number;
  status: string;
  client: string;
  address: string;
  service: string;
  start: string;
  minutes: number;
  windowEnd: string;
  teamSize: number;
  draftTime: boolean;
  /** Assignment draft for this row: "ADD" (new, unpublished), "REMOVE" (leaving on publish) or null */
  draft: "ADD" | "REMOVE" | null;
  acknowledged: boolean;
  openShift: boolean;
  isReclean: boolean;
  conflicts: Conflict[];
  overrideReason: string | null;
  staffIds: string[];
};

const minuteOf = (d: Date) => torontoParts(d).minute;

function boardJob(j: LoadedJob, staffId: string | null, conflicts: Conflict[]): BoardJob {
  const e = effective(j);
  const a = staffId ? j.assignments.find((x) => x.staffId === staffId) : null;
  return {
    id: j.id,
    number: j.number,
    status: j.status,
    client: j.client.displayName,
    address: `${j.property.line1}, ${j.property.city}`,
    service: j.service.name,
    start: e.start.toISOString(),
    minutes: e.minutes,
    windowEnd: e.windowEnd.toISOString(),
    teamSize: j.teamSize,
    draftTime: Boolean(j.pendingWindowStart),
    draft: a?.draft ?? null,
    acknowledged: Boolean(a?.acknowledgedAt),
    openShift: j.openShift,
    isReclean: j.isReclean,
    conflicts,
    overrideReason: a?.overrideReason ?? null,
    staffIds: j.assignments.filter((x) => x.draft !== "REMOVE").map((x) => x.staffId),
  };
}

export async function getDayBoard(ymd: string) {
  const from = dayStart(ymd);
  const to = dayStart(addDaysYmd(ymd, 1));
  const [jobs, { staff, contexts, settings }, drafts, pendingClaims] = await Promise.all([
    loadJobs(from, to),
    staffContexts(ymd),
    draftCount(),
    db.openShiftClaim.findMany({
      where: {
        status: "PENDING",
        job: {
          OR: [
            { windowStart: { gte: from, lt: to } },
            { pendingWindowStart: { gte: from, lt: to } },
          ],
        },
      },
      include: { staff: { select: { firstName: true, lastName: true } } },
    }),
  ]);
  const travel = await travelFor([
    ...jobs.map(toSlot),
    ...[...contexts.values()].flatMap((c) => c.jobs),
  ]);
  const opts = { travel, bufferMinutes: settings.bufferMinutes };
  const dow = torontoParts(new Date(`${ymd}T17:00:00Z`)).dow;

  const rows = staff.map((s) => {
    const ctx = contexts.get(s.id)!;
    const mine = jobs.filter((j) => j.assignments.some((a) => a.staffId === s.id));
    const withConflicts = mine.map((j) => {
      const removing = j.assignments.find((a) => a.staffId === s.id)?.draft === "REMOVE";
      const conflicts = removing
        ? []
        : checkAssignment(
            toSlot(j),
            {
              ...ctx,
              jobs: ctx.jobs.filter((x) => x.id !== j.id),
              weekMinutes:
                ctx.weekMinutes - (ctx.jobs.some((x) => x.id === j.id) ? toSlot(j).minutes : 0),
            },
            opts,
          );
      return boardJob(j, s.id, conflicts);
    });
    const team = s.teams[0]?.team ?? null;
    return {
      staffId: s.id,
      name: staffName(s),
      team: team ? { id: team.id, name: team.name, color: team.color } : null,
      isLead: Boolean(s.teams[0]?.isLead),
      skills: s.skills,
      availability: ctx.availability
        .filter((a) => a.dayOfWeek === dow)
        .map((a) => ({ start: a.startMinute, end: a.endMinute })),
      timeOff: ctx.timeOff
        .filter((t) => t.start < to && t.end > from)
        .map((t) => ({
          start: Math.max(BOARD_START_MIN - 60, t.start <= from ? 0 : minuteOf(t.start)),
          end: t.end >= to ? 24 * 60 : minuteOf(t.end),
          approved: t.approved,
        })),
      jobs: withConflicts,
      minutes: withConflicts
        .filter((j) => j.draft !== "REMOVE")
        .reduce((sum, j) => sum + j.minutes, 0),
    };
  });
  rows.sort(
    (a, b) =>
      (a.team?.name ?? "~").localeCompare(b.team?.name ?? "~") ||
      Number(b.isLead) - Number(a.isLead) ||
      a.name.localeCompare(b.name),
  );

  const staffList = [...contexts.values()];
  const unassigned = jobs
    .filter(
      (j) =>
        j.assignments.filter((a) => a.draft !== "REMOVE").length < j.teamSize &&
        ["REQUESTED", "CONFIRMED", "SCHEDULED"].includes(j.status),
    )
    .map((j) => {
      const ranked = rankCandidates(
        toSlot(j),
        staffList
          .filter((c) => !j.assignments.some((a) => a.staffId === c.id && a.draft !== "REMOVE"))
          .map((c) => ({ ...c, jobs: c.jobs.filter((x) => x.id !== j.id) })),
        opts,
      );
      const best = ranked.filter((c) => Number.isFinite(c.score)).slice(0, 2);
      return {
        ...boardJob(j, null, []),
        needed: j.teamSize - j.assignments.filter((a) => a.draft !== "REMOVE").length,
        suggestions: best.map((c) => ({
          staffId: c.staffId,
          name: c.name,
          reasons: c.reasons.slice(0, 2),
          warnings: c.conflicts.length,
        })),
      };
    });

  return {
    ymd,
    rows,
    openShifts: jobs
      .filter((j) => j.openShift)
      .map((j) => ({
        ...boardJob(j, null, []),
        claims: pendingClaims
          .filter((c) => c.jobId === j.id)
          .map((c) => ({ id: c.id, name: `${c.staff.firstName} ${c.staff.lastName}` })),
      })),
    unassigned,
    drafts,
    totals: {
      jobs: jobs.length,
      unassigned: unassigned.length,
      conflicts: rows.reduce((s, r) => s + r.jobs.filter((j) => j.conflicts.length).length, 0),
    },
  };
}
export type DayBoard = Awaited<ReturnType<typeof getDayBoard>>;

export async function getWeekBoard(ymd: string) {
  const monday = mondayOf(ymd);
  const days = Array.from({ length: 7 }, (_, i) => addDaysYmd(monday, i));
  // staffContexts already loads this exact week of jobs (Monday → next Monday); reuse it rather
  // than running the heavy job query twice.
  const [{ staff, contexts, weekJobs: jobs }, drafts] = await Promise.all([
    staffContexts(monday),
    draftCount(),
  ]);
  // Each job's Toronto day, computed once (not per staff × day).
  const byDay = new Map<string, LoadedJob[]>(days.map((d) => [d, []]));
  for (const j of jobs) byDay.get(torontoParts(effective(j).start).ymd)?.push(j);
  const rows = staff.map((s) => ({
    staffId: s.id,
    name: staffName(s),
    team: s.teams[0]?.team.name ?? null,
    weekMinutes: contexts.get(s.id)?.weekMinutes ?? 0,
    maxMinutes: s.maxHoursPerWeek * 60,
    timeOffDays: days.filter((d) =>
      contexts
        .get(s.id)
        ?.timeOff.some(
          (t) => t.approved && t.start < dayStart(addDaysYmd(d, 1)) && t.end > dayStart(d),
        ),
    ),
    cells: days.map((d) =>
      byDay
        .get(d)!
        .filter((j) => j.assignments.some((a) => a.staffId === s.id && a.draft !== "REMOVE"))
        .map((j) => boardJob(j, s.id, [])),
    ),
  }));
  const unassigned = days.map((d) =>
    byDay
      .get(d)!
      .filter((j) => j.assignments.filter((a) => a.draft !== "REMOVE").length < j.teamSize)
      .map((j) => boardJob(j, null, [])),
  );
  return { days, rows, unassigned, drafts };
}

export async function getMonthCounts(ymd: string) {
  const first = `${ymd.slice(0, 7)}-01`;
  const gridStart = mondayOf(first);
  const days = Array.from({ length: 42 }, (_, i) => addDaysYmd(gridStart, i));
  const jobs = await loadJobs(dayStart(days[0]!), dayStart(addDaysYmd(days.at(-1)!, 1)));
  const counts = new Map<string, { total: number; unassigned: number; drafts: number }>();
  for (const j of jobs) {
    const d = torontoParts(effective(j).start).ymd;
    const c = counts.get(d) ?? { total: 0, unassigned: 0, drafts: 0 };
    c.total++;
    if (j.assignments.filter((a) => a.draft !== "REMOVE").length < j.teamSize) c.unassigned++;
    if (j.pendingWindowStart || j.assignments.some((a) => a.draft)) c.drafts++;
    counts.set(d, c);
  }
  return {
    month: ymd.slice(0, 7),
    days: days.map((d) => ({
      ymd: d,
      inMonth: d.startsWith(ymd.slice(0, 7)),
      ...(counts.get(d) ?? { total: 0, unassigned: 0, drafts: 0 }),
    })),
  };
}

/** Map: pins (coords or null) and routes per cleaner in start order. */
export async function getMapData(ymd: string) {
  const jobs = await loadJobs(dayStart(ymd), dayStart(addDaysYmd(ymd, 1)));
  const staff = await db.staff.findMany({
    where: { id: { in: [...new Set(jobs.flatMap((j) => j.assignments.map((a) => a.staffId)))] } },
    select: { id: true, firstName: true, lastName: true, preferredName: true },
  });
  const pins = jobs.map((j) => ({
    ...boardJob(j, null, []),
    lat: j.property.latitude,
    lng: j.property.longitude,
  }));
  const routes = staff.map((s) => ({
    staffId: s.id,
    name: staffName(s),
    stops: pins
      .filter((p) => p.staffIds.includes(s.id))
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((p) => ({ jobId: p.id, number: p.number, lat: p.lat, lng: p.lng, start: p.start })),
  }));
  return { ymd, pins, routes };
}
