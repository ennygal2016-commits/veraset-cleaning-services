/**
 * Dispatch board writes. Every change is a *draft* (yellow on the board) until publish():
 *   assign → Assignment.draft = ADD · unassign → ADD rows deleted, published rows draft = REMOVE
 *   move/resize → Job.pending* fields
 * Conflicts (scheduling.ts) block a change unless the office gives an override reason (audited).
 * publish() applies drafts, moves jobs CONFIRMED ⇄ SCHEDULED through the state machine, notifies
 * affected staff (in-app + email, acknowledge required) and clients whose arrival window changed.
 */
import "server-only";

import { z } from "zod";

import { env } from "@/env";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { logAudit } from "@/server/services/audit";
import { notify } from "@/server/services/notify/engine";

import { applyTransition } from "./jobs/status";
import { formatWindow, torontoYmd } from "./pricing-time";
import { hasBlocking, type Conflict } from "./scheduling";
import { conflictsFor, effective } from "./scheduling-data";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type DispatchResult<T = object> =
  ({ ok: true } & T) | { ok: false; error: string; conflicts?: Conflict[] };

const DENIED = { ok: false as const, error: "You don't have permission to change the schedule." };
const isId = (v: string) => z.uuid().safeParse(v).success;
const SCHEDULABLE = ["REQUESTED", "CONFIRMED", "SCHEDULED"] as const;

async function editableJob(jobId: string) {
  if (!isId(jobId)) return null;
  const job = await db.job.findUnique({ where: { id: jobId }, include: { assignments: true } });
  return job && (SCHEDULABLE as readonly string[]).includes(job.status) ? job : null;
}

/** Conflicts gate: none → ok; any → need an override reason (returned so the UI can show the card). */
function gate(conflicts: Conflict[], overrideReason?: string | null) {
  if (!conflicts.length) return null;
  if (overrideReason?.trim()) return null;
  return {
    ok: false as const,
    error: hasBlocking(conflicts)
      ? "This assignment has conflicts."
      : "This assignment has warnings.",
    conflicts,
  };
}

export async function assignStaff(
  user: Actor,
  jobId: string,
  staffId: string,
  opts: { overrideReason?: string | null } & Ctx = {},
): Promise<DispatchResult<{ conflicts: Conflict[] }>> {
  if (!can(user, "schedule.edit") || !isId(staffId)) return DENIED;
  const job = await editableJob(jobId);
  if (!job) return { ok: false, error: "This job can't be rescheduled any more." };
  const existing = job.assignments.find((a) => a.staffId === staffId);
  if (existing && existing.draft !== "REMOVE") return { ok: false, error: "Already on this job." };
  const e = effective(job);
  const conflicts = await conflictsFor(jobId, staffId, { start: e.start, minutes: e.minutes });
  const blocked = gate(conflicts, opts.overrideReason);
  if (blocked) return blocked;
  const reason = conflicts.length ? opts.overrideReason!.trim().slice(0, 300) : null;
  if (existing)
    await db.assignment.update({
      where: { id: existing.id },
      data: { draft: null, overrideReason: reason ?? existing.overrideReason },
    });
  else
    await db.assignment.create({
      data: { jobId, staffId, draft: "ADD", overrideReason: reason, createdById: user.id },
    });
  if (job.openShift) await db.job.update({ where: { id: jobId }, data: { openShift: false } });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Job",
    entityId: jobId,
    after: { draft: "assign", staffId, conflicts: conflicts.map((c) => c.type) },
    reason: reason ?? undefined,
    ip: opts.ip,
    userAgent: opts.userAgent,
  });
  return { ok: true, conflicts };
}

export async function unassignStaff(
  user: Actor,
  jobId: string,
  staffId: string,
  ctx: Ctx = {},
): Promise<DispatchResult> {
  if (!can(user, "schedule.edit") || !isId(staffId)) return DENIED;
  const job = await editableJob(jobId);
  if (!job) return { ok: false, error: "This job can't be rescheduled any more." };
  const a = job.assignments.find((x) => x.staffId === staffId);
  if (!a || a.draft === "REMOVE") return { ok: false, error: "Not on this job." };
  if (a.draft === "ADD" && !a.publishedAt) await db.assignment.delete({ where: { id: a.id } });
  else await db.assignment.update({ where: { id: a.id }, data: { draft: "REMOVE" } });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Job",
    entityId: jobId,
    after: { draft: "unassign", staffId },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export const moveSchema = z.object({
  start: z.coerce.date(),
  minutes: z.coerce.number().int().min(30).max(720).optional(),
  /** Dropped on another person's row: swap them in */
  fromStaffId: z.uuid().nullish(),
  toStaffId: z.uuid().nullish(),
  overrideReason: z.string().trim().max(300).nullish(),
});

/** Drag on the timeline: new start (snapped by the UI), optional new length, optional row change. */
export async function moveJob(
  user: Actor,
  jobId: string,
  raw: z.input<typeof moveSchema>,
  ctx: Ctx = {},
): Promise<DispatchResult<{ conflicts: Conflict[] }>> {
  if (!can(user, "schedule.edit")) return DENIED;
  const parsed = moveSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid move." };
  const d = parsed.data;
  const job = await editableJob(jobId);
  if (!job) return { ok: false, error: "This job can't be rescheduled any more." };
  const minutes = d.minutes ?? effective(job).minutes;
  const windowLen = job.windowEnd.getTime() - job.windowStart.getTime();
  const staffIds = new Set(
    job.assignments.filter((a) => a.draft !== "REMOVE").map((a) => a.staffId),
  );
  if (d.fromStaffId && d.toStaffId && d.fromStaffId !== d.toStaffId) {
    staffIds.delete(d.fromStaffId);
    staffIds.add(d.toStaffId);
  } else if (d.toStaffId) staffIds.add(d.toStaffId);
  const conflicts = (
    await Promise.all([...staffIds].map((s) => conflictsFor(jobId, s, { start: d.start, minutes })))
  ).flat();
  const blocked = gate(conflicts, d.overrideReason);
  if (blocked) return blocked;
  const same = d.start.getTime() === job.windowStart.getTime() && minutes === job.estimatedMinutes;
  await db.job.update({
    where: { id: jobId },
    data: same
      ? { pendingWindowStart: null, pendingWindowEnd: null, pendingMinutes: null }
      : {
          pendingWindowStart: d.start,
          pendingWindowEnd: new Date(d.start.getTime() + windowLen),
          pendingMinutes: minutes,
        },
  });
  if (d.toStaffId && d.toStaffId !== d.fromStaffId) {
    if (d.fromStaffId) await unassignStaff(user, jobId, d.fromStaffId, ctx);
    const r = await assignStaff(user, jobId, d.toStaffId, {
      ...ctx,
      overrideReason: d.overrideReason ?? (conflicts.length ? "moved" : null),
    });
    if (!r.ok && !("conflicts" in r && r.conflicts)) return r;
  }
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Job",
    entityId: jobId,
    after: {
      draft: "move",
      start: d.start,
      minutes,
      toStaffId: d.toStaffId ?? null,
      conflicts: conflicts.map((c) => c.type),
    },
    reason: conflicts.length ? (d.overrideReason ?? undefined) : undefined,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, conflicts };
}

/** Count of unpublished changes (for "Publish changes (n)"). */
export async function draftCount() {
  const [a, j] = await Promise.all([
    db.assignment.count({ where: { draft: { not: null } } }),
    db.job.count({ where: { pendingWindowStart: { not: null } } }),
  ]);
  return a + j;
}

export async function discardDrafts(
  user: Actor,
  ctx: Ctx = {},
): Promise<DispatchResult<{ discarded: number }>> {
  if (!can(user, "schedule.edit")) return DENIED;
  const n = await db.$transaction(async (tx) => {
    const added = await tx.assignment.deleteMany({ where: { draft: "ADD", publishedAt: null } });
    const removed = await tx.assignment.updateMany({
      where: { draft: { not: null } },
      data: { draft: null },
    });
    const moved = await tx.job.updateMany({
      where: { pendingWindowStart: { not: null } },
      data: { pendingWindowStart: null, pendingWindowEnd: null, pendingMinutes: null },
    });
    return added.count + removed.count + moved.count;
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Schedule",
    after: { discardedDrafts: n },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, discarded: n };
}

const fmtDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);

export async function publish(
  user: Actor,
  ctx: Ctx = {},
): Promise<DispatchResult<{ jobs: number; staffNotified: number; clientsNotified: number }>> {
  if (!can(user, "schedule.edit")) return DENIED;
  const now = ctx.now ?? new Date();
  const jobs = await db.job.findMany({
    where: {
      OR: [
        { pendingWindowStart: { not: null } },
        { assignments: { some: { draft: { not: null } } } },
      ],
    },
    include: {
      assignments: {
        include: {
          staff: {
            select: { id: true, userId: true, firstName: true, user: { select: { email: true } } },
          },
        },
      },
      client: { select: { displayName: true, email: true } },
      property: { select: { line1: true, city: true } },
      service: { select: { name: true } },
    },
  });
  const staffMsgs = new Map<
    string,
    { staffId: string; lines: string[]; entity: string; today: boolean }
  >();
  const clientMsgs: { to: string; name: string; when: string }[] = [];
  const push = (s: { id: string; userId: string }, line: string, jobId: string, start: Date) => {
    const m = staffMsgs.get(s.userId) ?? { staffId: s.id, lines: [], entity: jobId, today: false };
    m.lines.push(line);
    m.today ||= torontoYmd(start) === torontoYmd(now);
    staffMsgs.set(s.userId, m);
  };

  for (const j of jobs) {
    await db.$transaction(async (tx) => {
      const moved = Boolean(j.pendingWindowStart);
      const start = j.pendingWindowStart ?? j.windowStart;
      const windowEnd = j.pendingWindowEnd ?? j.windowEnd;
      const desc = `J-${j.number} ${j.service.name} · ${j.client.displayName}, ${j.property.line1} · ${fmtDay(start)} ${formatWindow(start, windowEnd)}`;
      if (moved) {
        await tx.job.update({
          where: { id: j.id },
          data: {
            windowStart: start,
            windowEnd,
            estimatedMinutes: j.pendingMinutes ?? j.estimatedMinutes,
            serviceDate: new Date(`${torontoYmd(start)}T00:00:00Z`),
            pendingWindowStart: null,
            pendingWindowEnd: null,
            pendingMinutes: null,
            lateAlertedAt: null,
          },
        });
        if (j.client.email && start.getTime() !== j.windowStart.getTime())
          clientMsgs.push({
            to: j.client.email,
            name: j.client.displayName,
            when: `${fmtDay(start)}, ${formatWindow(start, windowEnd)}`,
          });
      }
      for (const a of j.assignments) {
        if (a.draft === "ADD") {
          await tx.assignment.update({
            where: { id: a.id },
            data: { draft: null, publishedAt: now, acknowledgedAt: null },
          });
          push(a.staff, `New: ${desc}`, j.id, start);
        } else if (a.draft === "REMOVE") {
          await tx.assignment.delete({ where: { id: a.id } });
          push(a.staff, `Removed: J-${j.number} on ${fmtDay(j.windowStart)}`, j.id, j.windowStart);
        } else if (moved) {
          await tx.assignment.update({ where: { id: a.id }, data: { acknowledgedAt: null } });
          push(a.staff, `Time changed: ${desc}`, j.id, start);
        }
      }
      const live = await tx.assignment.count({ where: { jobId: j.id } });
      if (j.status === "CONFIRMED" && live > 0)
        await applyTransition(
          tx,
          j.id,
          "SCHEDULED",
          { kind: "user", id: user.id },
          { at: now, metadata: { published: true } },
        );
      if (j.status === "SCHEDULED" && live === 0)
        await applyTransition(
          tx,
          j.id,
          "CONFIRMED",
          { kind: "user", id: user.id },
          { at: now, reason: "All cleaners removed on publish" },
        );
    });
  }

  // Cleaners: "shift.changed" through the notification engine (push + SMS; SMS waits for the end of
  // quiet hours unless one of the changed visits is today).
  const ackUrl = new URL("/staff/schedule", env.NEXT_PUBLIC_APP_URL).toString();
  for (const m of staffMsgs.values()) {
    try {
      await notify(
        "shift.changed",
        { staff: m.staffId },
        { shift: { summary: m.lines.join(" · "), url: ackUrl }, job: { isToday: m.today } },
        { entity: { type: "Job", id: m.entity }, href: "/staff/schedule", now },
      );
    } catch (e) {
      console.error("[dispatch] staff notify", (e as Error).message);
    }
  }
  for (const c of clientMsgs) {
    await sendEmail({
      to: c.to,
      subject: "Your Brightnest visit has a new arrival window",
      tag: "visit-rescheduled",
      text: `Hi ${c.name},\n\nYour visit is now ${c.when}. Reply to this email if that doesn't work.`,
      html: `<p style="font-family:Arial,sans-serif;font-size:15px">Hi ${c.name.replace(/[<>&"]/g, "")},<br><br>Your visit is now <strong>${c.when}</strong>. Reply to this email if that doesn't work.</p>`,
    }).catch((e: Error) => console.error("[dispatch] client email", e.message));
  }
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Schedule",
    after: {
      published: jobs.length,
      staffNotified: staffMsgs.size,
      clientsNotified: clientMsgs.length,
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return {
    ok: true,
    jobs: jobs.length,
    staffNotified: staffMsgs.size,
    clientsNotified: clientMsgs.length,
  };
}

/** Staff app: acknowledge my published assignments (all, or one). */
export async function acknowledge(staffUserId: string, assignmentId?: string) {
  const staff = await db.staff.findUnique({ where: { userId: staffUserId }, select: { id: true } });
  if (!staff) return { ok: false as const, error: "No staff profile." };
  const { count } = await db.assignment.updateMany({
    where: {
      staffId: staff.id,
      publishedAt: { not: null },
      draft: null,
      acknowledgedAt: null,
      ...(assignmentId && isId(assignmentId) ? { id: assignmentId } : {}),
    },
    data: { acknowledgedAt: new Date() },
  });
  return { ok: true as const, acknowledged: count };
}
