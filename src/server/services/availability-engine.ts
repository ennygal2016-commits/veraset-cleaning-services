/**
 * Pure slot finder (no I/O). availability.ts loads staff, jobs and settings and calls computeSlots.
 *
 * A candidate arrival window [s, s + windowMinutes] is offered when the job, planned to start at s
 * and run `durationMinutes`, fits inside business hours and enough qualified cleaners are free:
 *   - inside one of their availability blocks for the whole job,
 *   - no approved time off overlapping the job,
 *   - no assigned job within the travel buffer on either side,
 *   - their booked minutes that day + this job ≤ max daily minutes,
 * minus cleaners already promised to unassigned jobs that overlap (with buffer), and the zone's
 * concurrent-cleaner capacity is not exceeded.
 */
import { formatWindow, torontoMinuteToUtc } from "./pricing-time";

export type Interval = { start: number; end: number }; // epoch ms, half-open

export type StaffDay = {
  id: string;
  /** Availability blocks on this date (UTC ms). */
  available: Interval[];
  timeOff: Interval[];
  /** Assigned jobs (planned occupancy). */
  busy: Interval[];
  /** Minutes already booked that day. */
  bookedMinutes: number;
};

export type DemandBlock = Interval & { cleaners: number };

export type SlotParams = {
  ymd: string;
  /** Business hours as minutes after midnight (Toronto); null = closed. */
  hours: { open: number; close: number } | null;
  windowMinutes: number;
  stepMinutes: number;
  durationMinutes: number;
  teamSize: number;
  bufferMinutes: number;
  maxDailyMinutes: number;
  leadTimeMinutes: number;
  now: Date;
  staff: StaffDay[];
  /** Booked-but-unassigned jobs drawing on the same staff pool. */
  unassigned: DemandBlock[];
  /** Every active job in the zone (assigned or not), for the concurrency cap. */
  zoneLoad: DemandBlock[];
  zoneCapacity: number | null;
};

export type Slot = { start: Date; end: Date; label: string; spareCleaners: number };

const MIN = 60_000;
const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

export function computeSlots(p: SlotParams): Slot[] {
  if (!p.hours || p.durationMinutes <= 0 || p.teamSize <= 0) return [];
  const slots: Slot[] = [];
  const earliest = p.now.getTime() + p.leadTimeMinutes * MIN;
  for (let m = p.hours.open; m + p.durationMinutes <= p.hours.close; m += p.stepMinutes) {
    const start = torontoMinuteToUtc(p.ymd, m).getTime();
    if (start < earliest) continue;
    const job: Interval = { start, end: start + p.durationMinutes * MIN };
    const padded: Interval = {
      start: job.start - p.bufferMinutes * MIN,
      end: job.end + p.bufferMinutes * MIN,
    };

    const free = p.staff.filter(
      (s) =>
        s.available.some((a) => a.start <= job.start && job.end <= a.end) &&
        !s.timeOff.some((t) => overlaps(t, job)) &&
        !s.busy.some((b) => overlaps(b, padded)) &&
        s.bookedMinutes + p.durationMinutes <= p.maxDailyMinutes,
    ).length;
    const promised = p.unassigned
      .filter((u) => overlaps(u, padded))
      .reduce((n, u) => n + u.cleaners, 0);
    const spare = free - promised;
    if (spare < p.teamSize) continue;

    if (p.zoneCapacity !== null) {
      const concurrent = p.zoneLoad
        .filter((z) => overlaps(z, job))
        .reduce((n, z) => n + z.cleaners, 0);
      if (concurrent + p.teamSize > p.zoneCapacity) continue;
    }
    const end = new Date(start + p.windowMinutes * MIN);
    slots.push({
      start: new Date(start),
      end,
      label: formatWindow(new Date(start), end),
      spareCleaners: spare,
    });
  }
  return slots;
}
