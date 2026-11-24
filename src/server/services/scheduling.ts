/**
 * Scheduling rules (pure; no DB, no network — fully unit-tested). Given a job and a cleaner's
 * context, list conflicts; score candidates; and auto-assign a day's open jobs greedily.
 *
 * Occupancy of a job = [windowStart, windowStart + estimatedMinutes] (crew on site). Travel time
 * between consecutive jobs comes from an injected lookup (Google Distance Matrix with a cache and a
 * straight-line fallback live in scheduling-travel.ts).
 */
export type Place = { key: string; lat?: number | null; lng?: number | null; fsa?: string | null };

export type SlotJob = {
  id: string;
  start: Date;
  minutes: number;
  clientId: string;
  requiredSkill?: string | null;
  zoneId?: string | null;
  place: Place;
  teamSize?: number;
};

export type Availability = { dayOfWeek: number; startMinute: number; endMinute: number };
export type TimeOff = { start: Date; end: Date; approved: boolean };

export type StaffContext = {
  id: string;
  name: string;
  skills: string[];
  zoneIds: string[];
  maxMinutesPerDay: number;
  maxMinutesPerWeek: number;
  availability: Availability[];
  timeOff: TimeOff[];
  /** Other jobs this cleaner holds (draft or published), excluding the job being checked. */
  jobs: SlotJob[];
  /** Minutes already scheduled in the job's week (Mon–Sun, Toronto), excluding the job being checked. */
  weekMinutes: number;
  blockedClientIds: string[];
  preferredClientIds: string[];
};

export type ConflictType =
  | "double_booking"
  | "time_off"
  | "outside_availability"
  | "missing_skill"
  | "travel"
  | "max_daily_hours"
  | "max_weekly_hours"
  | "do_not_send"
  | "outside_zone";
export type Conflict = {
  type: ConflictType;
  severity: "error" | "warning";
  message: string;
  withJobId?: string;
};

export type TravelLookup = (from: Place, to: Place) => number;
export type CheckOptions = { travel: TravelLookup; bufferMinutes: number };

const TZ = "America/Toronto";
const end = (j: { start: Date; minutes: number }) =>
  new Date(j.start.getTime() + j.minutes * 60_000);
const overlaps = (a0: Date, a1: Date, b0: Date, b1: Date) => a0 < b1 && b0 < a1;

// Intl formatters are expensive to construct; the board and conflict engine call these thousands
// of times per request, so build them once.
const PARTS_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hourCycle: "h23",
});
const HHMM_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  hour: "numeric",
  minute: "2-digit",
});
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Toronto local day-of-week (0 = Sunday), minute of day and calendar day for an instant. */
export function torontoParts(d: Date) {
  const parts: Record<string, string> = {};
  for (const p of PARTS_FMT.formatToParts(d)) parts[p.type] = p.value;
  return {
    dow: DOW.indexOf(parts.weekday!),
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    ymd: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

const hhmm = (d: Date) => HHMM_FMT.format(d);
const hours = (m: number) => `${Math.round((m / 60) * 10) / 10} h`;

export function checkAssignment(job: SlotJob, s: StaffContext, opts: CheckOptions): Conflict[] {
  const out: Conflict[] = [];
  const j0 = job.start;
  const j1 = end(job);
  const day = torontoParts(j0);

  if (s.blockedClientIds.includes(job.clientId))
    out.push({
      type: "do_not_send",
      severity: "error",
      message: `${s.name} is on this client's do-not-send list.`,
    });
  if (job.requiredSkill && !s.skills.includes(job.requiredSkill))
    out.push({
      type: "missing_skill",
      severity: "error",
      message: `Needs the "${job.requiredSkill}" skill, which ${s.name} doesn't have.`,
    });

  for (const t of s.timeOff) {
    if (overlaps(j0, j1, t.start, t.end)) {
      out.push({
        type: "time_off",
        severity: t.approved ? "error" : "warning",
        message: t.approved
          ? `${s.name} has approved time off (${hhmm(t.start)} – ${hhmm(t.end)}).`
          : `${s.name} has requested time off then (pending approval).`,
      });
      break;
    }
  }

  const sameDay = s.jobs
    .filter((o) => torontoParts(o.start).ymd === day.ymd)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  for (const o of sameDay) {
    if (overlaps(j0, j1, o.start, end(o)))
      out.push({
        type: "double_booking",
        severity: "error",
        message: `${s.name} is already on another job ${hhmm(o.start)}–${hhmm(end(o))}.`,
        withJobId: o.id,
      });
  }

  const blocks = s.availability.filter((a) => a.dayOfWeek === day.dow);
  const startMin = day.minute;
  const endMin = startMin + job.minutes;
  if (!blocks.length)
    out.push({
      type: "outside_availability",
      severity: "warning",
      message: `${s.name} isn't available on ${["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"][day.dow]}.`,
    });
  else if (!blocks.some((b) => b.startMinute <= startMin && endMin <= b.endMinute))
    out.push({
      type: "outside_availability",
      severity: "warning",
      message: `Outside ${s.name}'s availability that day.`,
    });

  // Travel: from the job before (its end) and to the job after (its start), plus a buffer.
  const prev = [...sameDay].reverse().find((o) => end(o) <= j0);
  const next = sameDay.find((o) => o.start >= j1);
  if (prev) {
    const need = opts.travel(prev.place, job.place) + opts.bufferMinutes;
    const gap = Math.round((j0.getTime() - end(prev).getTime()) / 60_000);
    if (gap < need)
      out.push({
        type: "travel",
        severity: "warning",
        message: `Only ${gap} min after the previous job; about ${need} min needed to get there.`,
        withJobId: prev.id,
      });
  }
  if (next) {
    const need = opts.travel(job.place, next.place) + opts.bufferMinutes;
    const gap = Math.round((next.start.getTime() - j1.getTime()) / 60_000);
    if (gap < need)
      out.push({
        type: "travel",
        severity: "warning",
        message: `Only ${gap} min before the next job; about ${need} min needed to get there.`,
        withJobId: next.id,
      });
  }

  const dayMinutes = sameDay.reduce((sum, o) => sum + o.minutes, 0) + job.minutes;
  if (dayMinutes > s.maxMinutesPerDay)
    out.push({
      type: "max_daily_hours",
      severity: "warning",
      message: `${s.name} would work ${hours(dayMinutes)} that day (max ${hours(s.maxMinutesPerDay)}).`,
    });
  const week = s.weekMinutes + job.minutes;
  if (week > s.maxMinutesPerWeek)
    out.push({
      type: "max_weekly_hours",
      severity: "warning",
      message: `${s.name} would reach ${hours(week)} that week (max ${hours(s.maxMinutesPerWeek)}; overtime after 44 h).`,
    });

  if (job.zoneId && s.zoneIds.length && !s.zoneIds.includes(job.zoneId))
    out.push({
      type: "outside_zone",
      severity: "warning",
      message: `Outside ${s.name}'s usual zones.`,
    });
  return out;
}

export const hasBlocking = (c: Conflict[]) => c.some((x) => x.severity === "error");

export type Candidate = {
  staffId: string;
  name: string;
  score: number;
  reasons: string[];
  conflicts: Conflict[];
};

/** Higher is better. Candidates with an error-level conflict are not eligible (score -Infinity). */
export function scoreCandidate(job: SlotJob, s: StaffContext, opts: CheckOptions): Candidate {
  const conflicts = checkAssignment(job, s, opts);
  const reasons: string[] = [];
  if (hasBlocking(conflicts))
    return {
      staffId: s.id,
      name: s.name,
      score: Number.NEGATIVE_INFINITY,
      reasons: conflicts.filter((c) => c.severity === "error").map((c) => c.message),
      conflicts,
    };
  let score = 100;
  if (s.preferredClientIds.includes(job.clientId)) {
    score += 40;
    reasons.push("Client's preferred cleaner");
  }
  if (job.zoneId && s.zoneIds.includes(job.zoneId)) {
    score += 20;
    reasons.push("Works this zone");
  }
  if (job.requiredSkill) {
    score += 10;
    reasons.push(`Has ${job.requiredSkill}`);
  }
  const day = torontoParts(job.start).ymd;
  const dayJobs = s.jobs.filter((o) => torontoParts(o.start).ymd === day);
  const dayMinutes = dayJobs.reduce((a, o) => a + o.minutes, 0);
  score -= (dayMinutes / 60) * 4; // spread the work
  score -= (s.weekMinutes / 60) * 1;
  if (!dayMinutes) reasons.push("Free that day");
  const prev = dayJobs
    .filter((o) => end(o) <= job.start)
    .sort((a, b) => b.start.getTime() - a.start.getTime())[0];
  if (prev) {
    const t = opts.travel(prev.place, job.place);
    score -= t / 2;
    if (t <= 15) reasons.push(`${t} min from the previous job`);
  }
  score -= conflicts.length * 15; // each warning costs
  if (!conflicts.some((c) => c.type === "outside_availability")) reasons.push("Available");
  return { staffId: s.id, name: s.name, score: Math.round(score * 10) / 10, reasons, conflicts };
}

export function rankCandidates(
  job: SlotJob,
  staff: StaffContext[],
  opts: CheckOptions,
): Candidate[] {
  return staff
    .map((s) => scoreCandidate(job, s, opts))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export type AutoAssignJob = SlotJob & { needed: number; assignedStaffIds: string[] };
export type Proposal = {
  jobId: string;
  staffIds: string[];
  candidates: Candidate[];
  unfilled: number;
};

/**
 * Greedy auto-assign for one day: earliest jobs first; each pick is added to that cleaner's context
 * so later jobs see the new workload, travel and double-booking. Only conflict-free (no errors)
 * candidates are chosen; warnings are allowed but lower the score.
 */
export function autoAssign(
  jobs: AutoAssignJob[],
  staff: StaffContext[],
  opts: CheckOptions,
): Proposal[] {
  const ctx = new Map(staff.map((s) => [s.id, { ...s, jobs: [...s.jobs] }]));
  const out: Proposal[] = [];
  for (const job of [...jobs].sort(
    (a, b) => a.start.getTime() - b.start.getTime() || b.minutes - a.minutes,
  )) {
    const pool = [...ctx.values()].filter((s) => !job.assignedStaffIds.includes(s.id));
    const picked: string[] = [];
    let ranked: Candidate[] = [];
    for (let k = 0; k < job.needed; k++) {
      ranked = rankCandidates(
        job,
        pool.filter((s) => !picked.includes(s.id)),
        opts,
      );
      const best = ranked.find((c) => Number.isFinite(c.score));
      if (!best) break;
      picked.push(best.staffId);
      const s = ctx.get(best.staffId)!;
      s.jobs.push(job);
      s.weekMinutes += job.minutes;
    }
    out.push({
      jobId: job.id,
      staffIds: picked,
      candidates: ranked.slice(0, 5),
      unfilled: job.needed - picked.length,
    });
  }
  return out;
}

/** Straight-line fallback: haversine km at ~28 km/h city driving + 5 min parking, rounded up to 5. */
export function straightLineMinutes(a: Place, b: Place): number | null {
  if (a.key === b.key) return 0;
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * R * Math.asin(Math.sqrt(h)) * 1.3; // roads aren't straight
  return Math.ceil(((km / 28) * 60 + 5) / 5) * 5;
}

/** Without coordinates: same FSA ~10 min, same district (first 2 chars) ~20, same region letter ~35, else 50. */
export function fsaMinutes(a: Place, b: Place): number {
  if (a.key === b.key) return 0;
  const x = (a.fsa ?? "").toUpperCase();
  const y = (b.fsa ?? "").toUpperCase();
  if (!x || !y) return 30;
  if (x === y) return 10;
  if (x.slice(0, 2) === y.slice(0, 2)) return 20;
  if (x[0] === y[0]) return 35;
  return 50;
}
