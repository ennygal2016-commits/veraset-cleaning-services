/**
 * Staff app data (also the offline snapshot the app keeps in IndexedDB): today's published visits
 * for the signed-in cleaner with their checklist (created from the template on first view), photo
 * counts and required-photo state, the open time entry, this week's hours, tips, announcements.
 * Never includes access codes (those are revealed separately, audited) or client phone numbers.
 */
import "server-only";

import type { Prisma } from "@prisma/client";

import { db } from "@/server/db";
import { geofenceRadius } from "@/server/services/payroll";
import { weekStartOf, workedMinutes } from "@/server/services/payroll-engine";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";

type Tx = Prisma.TransactionClient;

/** Create the job's checklist from its template (job → property → service default) plus one task per add-on. */
export async function ensureChecklist(jobId: string, tx: Tx | typeof db = db) {
  if (await tx.jobChecklistResult.count({ where: { jobId } })) return;
  const job = await tx.job.findUnique({
    where: { id: jobId },
    select: {
      checklistTemplateId: true,
      property: { select: { checklistTemplateId: true } },
      service: { select: { checklistTemplateId: true } },
      addOns: { include: { addOn: { select: { name: true } } } },
    },
  });
  if (!job) return;
  // A template chosen for this visit wins; otherwise the property's own checklist (override), then the
  // service default (bookings copy the service default onto the job, so that alone isn't a choice).
  const chosen =
    job.checklistTemplateId && job.checklistTemplateId !== job.service.checklistTemplateId
      ? job.checklistTemplateId
      : null;
  const templateId =
    chosen ??
    job.property.checklistTemplateId ??
    job.checklistTemplateId ??
    job.service.checklistTemplateId;
  const items = templateId
    ? await tx.checklistItem.findMany({
        where: { templateId, isAddOn: false },
        orderBy: { sortOrder: "asc" },
      })
    : [];
  const rows = [
    ...items.map((i) => ({
      jobId,
      checklistItemId: i.id,
      room: i.room,
      label: i.label,
      sortOrder: i.sortOrder,
    })),
    ...job.addOns.map((a, k) => ({
      jobId,
      checklistItemId: null,
      room: "Add-ons",
      label: a.addOn.name,
      sortOrder: 1000 + k,
    })),
  ];
  if (rows.length) await tx.jobChecklistResult.createMany({ data: rows });
}

const visitSelect = {
  id: true,
  acknowledgedAt: true,
  role: true,
  job: {
    select: {
      id: true,
      number: true,
      status: true,
      windowStart: true,
      windowEnd: true,
      estimatedMinutes: true,
      instructions: true,
      internalNotes: true,
      enRouteAt: true,
      checkedInAt: true,
      completedAt: true,
      photoSkipReason: true,
      teamSize: true,
      service: { select: { name: true } },
      client: { select: { displayName: true } },
      property: {
        select: {
          line1: true,
          line2: true,
          city: true,
          postalCode: true,
          latitude: true,
          longitude: true,
          entryMethod: true,
          hasPets: true,
          petNotes: true,
          parkingNotes: true,
          hazards: true,
          roomPreferences: true,
          accessCodeEnc: true,
          alarmCodeEnc: true,
          accessNotesEnc: true,
        },
      },
      checklistResults: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          room: true,
          label: true,
          status: true,
          note: true,
          completedAt: true,
          updatedAt: true,
          assignedStaffId: true,
          item: { select: { requiresPhoto: true } },
          _count: { select: { photos: { where: { deletedAt: null } } } },
        },
      },
      photos: {
        where: { deletedAt: null },
        select: { id: true, kind: true, checklistResultId: true },
      },
      assignments: {
        where: { publishedAt: { not: null } },
        select: {
          staffId: true,
          role: true,
          staff: { select: { firstName: true, preferredName: true } },
        },
      },
    },
  },
} satisfies Prisma.AssignmentSelect;

export type AppJob = ReturnType<typeof toAppJob>;

function toAppJob(
  a: Prisma.AssignmentGetPayload<{ select: typeof visitSelect }>,
  openJobId: string | null,
) {
  const j = a.job;
  const p = j.property;
  const rooms = [...new Set(j.checklistResults.map((r) => r.room))];
  const prefs = (p.roomPreferences ?? {}) as Record<string, string>;
  return {
    assignmentId: a.id,
    acknowledged: Boolean(a.acknowledgedAt),
    isLead: a.role === "LEAD",
    id: j.id,
    number: j.number,
    status: j.status,
    windowStart: j.windowStart.toISOString(),
    windowEnd: j.windowEnd.toISOString(),
    minutes: j.estimatedMinutes,
    service: j.service.name,
    client: j.client.displayName,
    address: [p.line1, p.line2, p.city].filter(Boolean).join(", "),
    postalCode: p.postalCode,
    lat: p.latitude,
    lng: p.longitude,
    entryMethod: p.entryMethod,
    hasAccessDetails: Boolean(p.accessCodeEnc || p.alarmCodeEnc || p.accessNotesEnc),
    notes: {
      instructions: j.instructions,
      office: j.internalNotes,
      pets: p.hasPets ? (p.petNotes ?? "Pets in the home") : null,
      parking: p.parkingNotes,
      hazards: p.hazards,
      focus: Object.entries(prefs).map(([room, note]) => ({ room, note })),
    },
    crew: j.assignments.map((x) => ({
      staffId: x.staffId,
      name: x.staff.preferredName ?? x.staff.firstName,
      lead: x.role === "LEAD",
    })),
    onMyWayAt: j.enRouteAt?.toISOString() ?? null,
    checkedInAt: j.checkedInAt?.toISOString() ?? null,
    checkedIn: openJobId === j.id,
    rooms: rooms.map((room) => ({
      room,
      total: j.checklistResults.filter((r) => r.room === room).length,
      done: j.checklistResults.filter((r) => r.room === room && r.status !== "PENDING").length,
    })),
    tasks: j.checklistResults.map((r) => ({
      id: r.id,
      room: r.room,
      label: r.label,
      status: r.status,
      note: r.note,
      requiresPhoto: Boolean(r.item?.requiresPhoto),
      photos: r._count.photos,
      assignedStaffId: r.assignedStaffId,
      updatedAt: r.updatedAt.toISOString(),
    })),
    photos: {
      before: j.photos.filter((x) => x.kind === "BEFORE").length,
      after: j.photos.filter((x) => x.kind === "AFTER").length,
    },
  };
}

export async function staffFor(userId: string) {
  return db.staff.findUnique({
    where: { userId },
    select: {
      id: true,
      firstName: true,
      preferredName: true,
      lastName: true,
      phone: true,
      teams: { select: { isLead: true, teamId: true, team: { select: { name: true } } } },
      user: { select: { roles: { select: { role: { select: { key: true } } } } } },
    },
  });
}

export async function getStaffToday(userId: string, now = new Date()) {
  const staff = await staffFor(userId);
  if (!staff) return null;
  const today = torontoYmd(now);
  const from = torontoMinuteToUtc(today, 0);
  const to = torontoMinuteToUtc(addDaysYmd(today, 1), 0);
  const visits = await db.assignment.findMany({
    where: {
      staffId: staff.id,
      publishedAt: { not: null },
      job: { windowStart: { gte: from, lt: to }, status: { notIn: ["CANCELLED"] } },
    },
    select: { job: { select: { id: true } } },
  });
  for (const v of visits) await ensureChecklist(v.job.id);
  const [rows, open, weekEntries, announcements, radius] = await Promise.all([
    db.assignment.findMany({
      where: {
        staffId: staff.id,
        publishedAt: { not: null },
        job: { windowStart: { gte: from, lt: to }, status: { notIn: ["CANCELLED"] } },
      },
      orderBy: { job: { windowStart: "asc" } },
      select: visitSelect,
    }),
    db.timeEntry.findFirst({
      where: { staffId: staff.id, clockOutAt: null, deletedAt: null },
      select: { jobId: true, clockInAt: true },
    }),
    db.timeEntry.findMany({
      where: {
        staffId: staff.id,
        deletedAt: null,
        clockInAt: { gte: torontoMinuteToUtc(weekStartOf(today), 0) },
      },
      select: { clockInAt: true, clockOutAt: true, breakMinutes: true, tipsCents: true },
    }),
    db.announcement.findMany({
      where: {
        deletedAt: null,
        publishedAt: { lte: now },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        ...(staff.teams.some((t) => t.isLead) ? {} : { audience: "ALL_STAFF" }),
      },
      orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }],
      take: 5,
      select: { id: true, title: true, body: true, pinned: true, publishedAt: true },
    }),
    geofenceRadius(),
  ]);
  const jobs = rows.map((r) => toAppJob(r, open?.jobId ?? null));
  const weekMinutes = weekEntries.reduce(
    (s, e) =>
      s +
      (e.clockOutAt
        ? workedMinutes({ start: e.clockInAt, end: e.clockOutAt, breakMinutes: e.breakMinutes })
        : Math.max(0, Math.round((now.getTime() - e.clockInAt.getTime()) / 60_000))),
    0,
  );
  return {
    generatedAt: now.toISOString(),
    today,
    geofenceRadius: radius,
    me: {
      staffId: staff.id,
      name: staff.preferredName ?? staff.firstName,
      isLead:
        staff.teams.some((t) => t.isLead) ||
        staff.user.roles.some((r) => r.role.key === "TEAM_LEAD"),
    },
    clock: { onTheClockSince: open?.clockInAt.toISOString() ?? null, jobId: open?.jobId ?? null },
    stats: { weekMinutes, weekTipsCents: weekEntries.reduce((s, e) => s + e.tipsCents, 0) },
    jobs,
    announcements: announcements.map((a) => ({ ...a, publishedAt: a.publishedAt.toISOString() })),
  };
}
export type StaffToday = NonNullable<Awaited<ReturnType<typeof getStaffToday>>>;
