/** Job report: checklist by room, skipped items with notes, before/after photos (signed URLs), time on site. */
import "server-only";

import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";

import { isUuid } from "./bookings";
import { jobWhere, type PortalScope } from "./scope-where";

export const REPORTABLE = ["COMPLETED", "INVOICED", "PAID"] as const;

export async function getJobReport(scope: PortalScope, jobId: string) {
  if (!isUuid(jobId)) return null;
  const job = await db.job.findFirst({
    where: jobWhere(scope, { id: jobId, status: { in: [...REPORTABLE] } }),
    include: {
      service: { select: { name: true } },
      property: { select: { label: true, line1: true, city: true } },
      checklistResults: {
        orderBy: [{ sortOrder: "asc" }],
        select: { id: true, room: true, label: true, status: true, note: true },
      },
      photos: {
        where: { deletedAt: null, kind: { in: ["BEFORE", "AFTER"] } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          kind: true,
          storageKey: true,
          caption: true,
          checklistResult: { select: { room: true } },
        },
      },
      timeEntries: { select: { clockInAt: true, clockOutAt: true, breakMinutes: true } },
      assignments: {
        where: { status: { not: "DECLINED" } },
        select: { staff: { select: { firstName: true, preferredName: true } } },
      },
    },
  });
  if (!job) return null;

  const rooms = new Map<
    string,
    {
      room: string;
      done: number;
      total: number;
      items: { label: string; status: string; note: string | null }[];
    }
  >();
  for (const r of job.checklistResults) {
    if (r.status === "NOT_APPLICABLE") continue;
    const room = rooms.get(r.room) ?? { room: r.room, done: 0, total: 0, items: [] };
    room.total++;
    if (r.status === "DONE") room.done++;
    room.items.push({ label: r.label, status: r.status, note: r.note });
    rooms.set(r.room, room);
  }
  const skipped = job.checklistResults
    .filter((r) => r.status === "SKIPPED")
    .map((r) => ({ room: r.room, label: r.label, note: r.note }));

  // Time on site: the team's first check-in to last check-out (falls back to the job timeline).
  const ins = job.timeEntries.map((t) => t.clockInAt.getTime());
  const outs = job.timeEntries.flatMap((t) => (t.clockOutAt ? [t.clockOutAt.getTime()] : []));
  const arrived = ins.length ? new Date(Math.min(...ins)) : job.checkedInAt;
  const left = outs.length ? new Date(Math.max(...outs)) : job.checkedOutAt;
  const minutesOnSite =
    arrived && left ? Math.max(0, Math.round((left.getTime() - arrived.getTime()) / 60_000)) : null;

  const photos = await Promise.all(
    job.photos.map(async (p) => ({
      id: p.id,
      kind: p.kind as "BEFORE" | "AFTER",
      caption: p.caption,
      room: p.checklistResult?.room ?? null,
      url: await signedReadUrl(p.storageKey, 600),
    })),
  );
  const done = [...rooms.values()].reduce((s, r) => s + r.done, 0);
  const total = [...rooms.values()].reduce((s, r) => s + r.total, 0);
  return {
    job,
    rooms: [...rooms.values()],
    skipped,
    photos,
    completion: { done, total },
    arrived,
    left,
    minutesOnSite,
    team: job.assignments.map((a) => a.staff.preferredName ?? a.staff.firstName),
  };
}
export type JobReport = NonNullable<Awaited<ReturnType<typeof getJobReport>>>;
