/**
 * Staff app time tracking: check in / check out on a visit with GPS. The distance to the property
 * is stored; beyond the geofence (Setting "staff.geofence", 150 m) the entry is still recorded but
 * flagged on the timesheet. Check-in moves the job to IN_PROGRESS; the last crew member's check-out
 * completes it (via the job state machine). Plus time-off requests and the office decision.
 */
import "server-only";

import { z } from "zod";

import { metresBetween } from "@/lib/geo";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { applyTransition, TransitionError } from "@/server/services/jobs/status";
import { notifyStaff, notifyUser } from "@/server/services/notifications";
import { geofenceRadius, periodFor } from "@/server/services/payroll";
import { addDaysYmd, torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";

export type StaffResult<T = object> =
  ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string> };

export { metresBetween };

const gps = z
  .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
  .nullable();

async function myAssignment(userId: string, jobId: string) {
  if (!z.uuid().safeParse(jobId).success) return null;
  const staff = await db.staff.findUnique({ where: { userId }, select: { id: true } });
  if (!staff) return null;
  const a = await db.assignment.findFirst({
    where: { jobId, staffId: staff.id, publishedAt: { not: null } },
    include: { job: { include: { property: { select: { latitude: true, longitude: true } } } } },
  });
  return a ? { staffId: staff.id, job: a.job } : null;
}

/** Device time for offline actions: never in the future, never more than 12 h old. */
export function clampDeviceTime(at: Date | string | null | undefined, now: Date) {
  const t = at ? new Date(at) : now;
  if (Number.isNaN(t.getTime()) || t > now) return now;
  return t.getTime() < now.getTime() - 12 * 3_600_000 ? now : t;
}

/**
 * Check in. Outside the geofence (or without a location) a reason is required; the entry is then
 * flagged on the timesheet and the office is told. `at` = device time (offline queue).
 */
export async function checkIn(
  userId: string,
  jobId: string,
  rawGps: unknown,
  opts: { at?: Date | string | null; reason?: string | null } = {},
  now = new Date(),
): Promise<
  StaffResult<{ distanceM: number | null; withinGeofence: boolean; needsReason?: boolean }>
> {
  const a = await myAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  const pos = gps.safeParse(rawGps ?? null);
  const p = pos.success ? pos.data : null;
  const open = await db.timeEntry.findFirst({
    where: { staffId: a.staffId, clockOutAt: null, deletedAt: null },
  });
  if (open)
    return open.jobId === jobId
      ? { ok: true, distanceM: open.clockInDistanceM, withinGeofence: true }
      : { ok: false, error: "Check out of your other visit first." };
  if (!["SCHEDULED", "EN_ROUTE", "IN_PROGRESS"].includes(a.job.status))
    return { ok: false, error: "This visit can't be started." };
  const prop = a.job.property;
  const distanceM =
    p && prop.latitude != null && prop.longitude != null
      ? metresBetween(p, { lat: prop.latitude, lng: prop.longitude })
      : null;
  const radius = await geofenceRadius();
  const outside = distanceM == null || distanceM > radius;
  const reason = opts.reason?.trim().slice(0, 300) || null;
  if (outside && !reason)
    return {
      ok: false,
      error:
        distanceM == null
          ? "We couldn't get your location. Add a reason to check in anyway."
          : `You're ${distanceM} m from the address (limit ${radius} m). Add a reason to check in anyway.`,
      needsReason: true,
      fieldErrors: { reason: "Required outside the geofence" },
    } as never;
  const at = clampDeviceTime(opts.at, now);
  const period = await periodFor(torontoYmd(at));
  try {
    await db.$transaction(async (tx) => {
      await tx.timeEntry.create({
        data: {
          staffId: a.staffId,
          jobId,
          payPeriodId: period.id,
          clockInAt: at,
          clockInLat: p?.lat,
          clockInLng: p?.lng,
          clockInDistanceM: distanceM,
          geofenceReason: outside ? reason : null,
          method: p ? "APP_GEOFENCE" : "APP_MANUAL",
          status: "OPEN",
          createdById: userId,
        },
      });
      if (a.job.status !== "IN_PROGRESS")
        await applyTransition(
          tx,
          jobId,
          "IN_PROGRESS",
          { kind: "staff", id: userId },
          { at, metadata: { distanceM, geofenceReason: outside ? reason : undefined } },
        );
    });
  } catch (err) {
    if (err instanceof TransitionError) return { ok: false, error: err.message };
    throw err;
  }
  if (outside)
    await notifyStaff({
      permission: "timesheets.edit",
      title: `Check-in outside the geofence: J-${a.job.number}`,
      body: `${distanceM == null ? "No location" : `${distanceM} m from the property (limit ${radius} m)`} · reason: ${reason}`,
      entity: { type: "Job", id: jobId },
    });
  return { ok: true, distanceM, withinGeofence: !outside };
}

/**
 * Check out. Blocked until required photos are in (before, after, and photo-required tasks) unless
 * a skip reason is given. The last crew member out completes the visit.
 */
export async function checkOut(
  userId: string,
  jobId: string,
  rawGps: unknown,
  opts: {
    breakMinutes?: number;
    mileageKm?: number;
    travelMinutes?: number;
    at?: Date | string | null;
    photoSkipReason?: string | null;
  } = {},
  now = new Date(),
): Promise<StaffResult<{ completed: boolean; missingPhotos?: string[] }>> {
  const a = await myAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  const entry = await db.timeEntry.findFirst({
    where: { staffId: a.staffId, jobId, clockOutAt: null, deletedAt: null },
  });
  if (!entry) {
    const closed = await db.timeEntry.findFirst({
      where: { staffId: a.staffId, jobId, clockOutAt: { not: null }, deletedAt: null },
    });
    return closed
      ? { ok: true, completed: a.job.status === "COMPLETED" }
      : { ok: false, error: "You're not checked in on this visit." };
  }
  const missing = await missingPhotosFor(jobId);
  const skip = opts.photoSkipReason?.trim().slice(0, 300) || null;
  if (missing.length && !skip)
    return {
      ok: false,
      error: `Before you check out, add ${missing.join(", ")} — or give a reason to skip.`,
      missingPhotos: missing,
    } as never;
  const pos = gps.safeParse(rawGps ?? null);
  const p = pos.success ? pos.data : null;
  const prop = a.job.property;
  const distanceM =
    p && prop.latitude != null && prop.longitude != null
      ? metresBetween(p, { lat: prop.latitude, lng: prop.longitude })
      : null;
  const clamp = (v: number | undefined, max: number) =>
    Math.max(0, Math.min(max, Math.round(v ?? 0)));
  let completed = false;
  const at = clampDeviceTime(opts.at, now);
  const end = at < entry.clockInAt ? now : at;
  await db.$transaction(async (tx) => {
    if (missing.length && skip)
      await tx.job.update({ where: { id: jobId }, data: { photoSkipReason: skip } });
    await tx.timeEntry.update({
      where: { id: entry.id },
      data: {
        clockOutAt: end,
        clockOutLat: p?.lat,
        clockOutLng: p?.lng,
        clockOutDistanceM: distanceM,
        breakMinutes: clamp(opts.breakMinutes, 240),
        mileageKm: clamp(opts.mileageKm, 500),
        travelMinutes: clamp(opts.travelMinutes, 240),
        status: "SUBMITTED",
      },
    });
    const stillIn = await tx.timeEntry.count({
      where: { jobId, clockOutAt: null, deletedAt: null, id: { not: entry.id } },
    });
    if (!stillIn && a.job.status === "IN_PROGRESS") {
      await applyTransition(
        tx,
        jobId,
        "COMPLETED",
        { kind: "staff", id: userId },
        {
          at: end,
          data: { checkedOutAt: end },
          metadata: missing.length ? { photoSkipReason: skip } : undefined,
        },
      );
      completed = true;
    }
  });
  // The visit is done: invoice it (auto-charge / pay link). Billing failures never undo the check-out.
  if (completed)
    await (
      await import("@/server/services/billing/invoices")
    ).billAfterTransition(jobId, "COMPLETED");
  // Then the client's "job completed" email (report + invoice) and the rating request 2 h later.
  if (completed)
    await (await import("@/server/services/notify/job-events")).notifyJobCompleted(jobId, now);
  return { ok: true, completed };
}

export const timeOffSchema = z
  .object({
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date"),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an end date"),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((d) => d.end >= d.start, {
    message: "The end date can't be before the start",
    path: ["end"],
  });

/** Whole days, Toronto time. Staff request (PENDING) or office creates for someone (APPROVED). */
export async function requestTimeOff(
  userId: string,
  raw: z.input<typeof timeOffSchema>,
  now = new Date(),
): Promise<StaffResult> {
  const parsed = timeOffSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check the dates.",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const d = parsed.data;
  if (d.start < torontoYmd(now)) return { ok: false, error: "Time off can't start in the past." };
  const staff = await db.staff.findUnique({
    where: { userId },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!staff) return { ok: false, error: "No staff profile." };
  const t = await db.timeOffRequest.create({
    data: {
      staffId: staff.id,
      startsAt: torontoMinuteToUtc(d.start, 0),
      endsAt: torontoMinuteToUtc(addDaysYmd(d.end, 1), 0),
      reason: d.reason || null,
    },
  });
  await notifyStaff({
    permission: "staff.edit",
    title: `Time-off request: ${staff.firstName} ${staff.lastName}`,
    body: `${d.start}${d.end !== d.start ? ` to ${d.end}` : ""}${d.reason ? ` · ${d.reason}` : ""}`,
    entity: { type: "Staff", id: staff.id },
  });
  await logAudit({
    actor: { id: userId },
    action: "CREATE",
    entity: "TimeOffRequest",
    entityId: t.id,
    after: { start: d.start, end: d.end },
  });
  return { ok: true };
}

export async function decideTimeOff(
  user: Pick<AuthUser, "id" | "permissions">,
  requestId: string,
  approve: boolean,
  ctx: { ip?: string | null; userAgent?: string | null } = {},
): Promise<StaffResult<{ clashes: number }>> {
  if (!can(user, "staff.edit") || !z.uuid().safeParse(requestId).success)
    return { ok: false, error: "You don't have permission to approve time off." };
  const t = await db.timeOffRequest.findUnique({
    where: { id: requestId },
    include: { staff: { select: { id: true, userId: true } } },
  });
  if (!t || t.status !== "PENDING")
    return { ok: false, error: "This request was already decided." };
  await db.timeOffRequest.update({
    where: { id: requestId },
    data: {
      status: approve ? "APPROVED" : "DECLINED",
      reviewedById: user.id,
      reviewedAt: new Date(),
    },
  });
  // Approved time off over existing published jobs shows as conflicts on the board.
  const clashes = approve
    ? await db.assignment.count({
        where: {
          staffId: t.staffId,
          draft: { not: "REMOVE" },
          job: {
            status: { in: ["CONFIRMED", "SCHEDULED"] },
            windowStart: { lt: t.endsAt },
            windowEnd: { gt: t.startsAt },
          },
        },
      })
    : 0;
  await notifyUser(t.staff.userId, {
    title: `Time off ${approve ? "approved" : "declined"}`,
    body: `${torontoYmd(t.startsAt)} to ${torontoYmd(new Date(t.endsAt.getTime() - 1))}`,
    href: "/staff/time-off",
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "TimeOffRequest",
    entityId: requestId,
    after: { status: approve ? "APPROVED" : "DECLINED", clashes },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, clashes };
}

/** Required photos still missing for a job (server rule). */
export async function missingPhotosFor(jobId: string) {
  const [photos, tasks] = await Promise.all([
    db.jobPhoto.findMany({
      where: { jobId, deletedAt: null },
      select: { kind: true, checklistResultId: true },
    }),
    db.jobChecklistResult.findMany({
      where: { jobId, status: "DONE", item: { requiresPhoto: true } },
      select: { id: true, label: true },
    }),
  ]);
  const out: string[] = [];
  if (!photos.some((p) => p.kind === "BEFORE")) out.push("a before photo");
  if (!photos.some((p) => p.kind === "AFTER")) out.push("an after photo");
  for (const t of tasks)
    if (!photos.some((p) => p.checklistResultId === t.id)) out.push(`a photo for “${t.label}”`);
  return out;
}
