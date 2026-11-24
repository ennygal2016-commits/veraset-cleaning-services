/**
 * What the crew recorded on a visit, for the admin job page: checklist results by room (who ticked
 * what, when), photos (signed URLs), check-in/out with geofence notes, photo-skip reason,
 * inspections and reported issues. Callers must have checked jobs.view.
 */
import "server-only";

import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";

export async function getJobFieldReport(jobId: string) {
  const job = await db.job.findUnique({
    where: { id: jobId },
    select: {
      photoSkipReason: true,
      checklistResults: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          room: true,
          label: true,
          status: true,
          note: true,
          completedAt: true,
          completedById: true,
          assignedStaffId: true,
          item: { select: { requiresPhoto: true } },
        },
      },
      photos: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        take: 60,
        select: {
          id: true,
          kind: true,
          storageKey: true,
          checklistResultId: true,
          takenAt: true,
          createdAt: true,
          incidentId: true,
        },
      },
      timeEntries: {
        where: { deletedAt: null },
        orderBy: { clockInAt: "asc" },
        select: {
          id: true,
          staffId: true,
          clockInAt: true,
          clockOutAt: true,
          clockInDistanceM: true,
          clockOutDistanceM: true,
          geofenceReason: true,
          method: true,
          status: true,
        },
      },
      inspections: {
        where: { deletedAt: null },
        orderBy: { inspectedAt: "desc" },
        select: {
          id: true,
          score: true,
          notes: true,
          inspectedAt: true,
          inspectorId: true,
          results: true,
        },
      },
      incidents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          type: true,
          status: true,
          description: true,
          occurredAt: true,
          ticket: { select: { id: true, number: true } },
        },
      },
    },
  });
  if (!job) return null;
  const staffIds = [
    ...new Set(
      [
        ...job.checklistResults.flatMap((r) => [r.completedById, r.assignedStaffId]),
        ...job.timeEntries.map((t) => t.staffId),
        ...job.inspections.map((i) => i.inspectorId),
      ].filter((x): x is string => Boolean(x)),
    ),
  ];
  const staff = await db.staff.findMany({
    where: { id: { in: staffIds } },
    select: { id: true, firstName: true, preferredName: true, lastName: true },
  });
  const name = (id: string | null) => {
    const s = staff.find((x) => x.id === id);
    return s ? `${s.preferredName ?? s.firstName} ${s.lastName.slice(0, 1)}.` : null;
  };
  const photos = await Promise.all(
    job.photos.map(async (p) => ({
      id: p.id,
      kind: p.kind,
      taskId: p.checklistResultId,
      incidentId: p.incidentId,
      at: p.takenAt ?? p.createdAt,
      url: await signedReadUrl(p.storageKey, 1800),
    })),
  );
  const rooms = [...new Set(job.checklistResults.map((r) => r.room))].map((room) => ({
    room,
    tasks: job.checklistResults
      .filter((r) => r.room === room)
      .map((r) => ({
        id: r.id,
        label: r.label,
        status: r.status,
        note: r.note,
        completedAt: r.completedAt,
        by: name(r.completedById),
        assignedTo: name(r.assignedStaffId),
        requiresPhoto: Boolean(r.item?.requiresPhoto),
        photos: photos.filter((p) => p.taskId === r.id).length,
      })),
  }));
  return {
    rooms,
    done: job.checklistResults.filter((r) => r.status !== "PENDING").length,
    total: job.checklistResults.length,
    photos,
    photoSkipReason: job.photoSkipReason,
    time: job.timeEntries.map((t) => ({ ...t, name: name(t.staffId) })),
    inspections: job.inspections.map((i) => ({ ...i, by: name(i.inspectorId) })),
    incidents: job.incidents,
  };
}
export type JobFieldReport = NonNullable<Awaited<ReturnType<typeof getJobFieldReport>>>;
