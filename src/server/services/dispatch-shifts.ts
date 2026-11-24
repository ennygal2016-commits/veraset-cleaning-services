/**
 * Open shifts and auto-assign.
 * - postOpenShift: the job appears in the staff app for eligible cleaners (no blocking conflict).
 *   Claims are first come; with Setting "scheduling".openShiftApproval the office approves first.
 *   An approved claim is published straight away (the cleaner asked for it).
 * - autoAssignPreview / autoAssignApply: rank candidates for every under-staffed job of a day and
 *   save the chosen ones as drafts (published later with everything else).
 */
import "server-only";

import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { notifyStaff, notifyUser } from "@/server/services/notifications";

import { assignStaff, type DispatchResult } from "./dispatch";
import { applyTransition } from "./jobs/status";
import { formatWindow } from "./pricing-time";
import { autoAssign, checkAssignment, hasBlocking, type Proposal } from "./scheduling";
import { dayStart, effective, loadJobs, staffContexts, toSlot, travelFor } from "./scheduling-data";
import { addDaysYmd } from "./pricing-time";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null };
const DENIED = { ok: false as const, error: "You don't have permission to change the schedule." };
const isId = (v: string) => z.uuid().safeParse(v).success;
const fmtDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);

export async function approvalRequired() {
  const row = await db.setting.findUnique({ where: { key: "scheduling" } });
  return Boolean((row?.value as { openShiftApproval?: boolean } | null)?.openShiftApproval);
}

export async function postOpenShift(
  user: Actor,
  jobId: string,
  ctx: Ctx = {},
): Promise<DispatchResult> {
  if (!can(user, "schedule.edit") || !isId(jobId)) return DENIED;
  const job = await db.job.findUnique({
    where: { id: jobId },
    include: { client: { select: { displayName: true } }, property: { select: { city: true } } },
  });
  if (!job || !["CONFIRMED", "SCHEDULED"].includes(job.status))
    return { ok: false, error: "Only confirmed jobs can be posted." };
  await db.job.update({
    where: { id: jobId },
    data: { openShift: true, openShiftPostedAt: new Date() },
  });
  // Tell only cleaners who could take it (no blocking conflict: time off, double-booking, skill, do-not-send).
  const full = (
    await loadJobs(
      new Date(job.windowStart.getTime() - 1),
      new Date(job.windowStart.getTime() + 1),
      { id: jobId },
    )
  )[0];
  if (full) {
    const slot = toSlot(full);
    const { contexts, staff, settings } = await staffContexts(
      slot.start.toISOString().slice(0, 10),
      { excludeJobIds: [jobId] },
    );
    const travel = await travelFor([slot, ...[...contexts.values()].flatMap((c) => c.jobs)]);
    for (const st of staff) {
      const c = contexts.get(st.id);
      if (
        !c ||
        full.assignments.some((a) => a.staffId === st.id) ||
        hasBlocking(checkAssignment(slot, c, { travel, bufferMinutes: settings.bufferMinutes }))
      )
        continue;
      await notifyUser(st.userId, {
        title: `Open shift: ${fmtDay(job.windowStart)} ${formatWindow(job.windowStart, job.windowEnd)}`,
        body: `${job.property.city} · ${Math.round((job.estimatedMinutes / 60) * 10) / 10} h · claim it in the app`,
        entity: { type: "Job", id: jobId },
        href: "/staff/schedule",
      });
    }
  }
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Job",
    entityId: jobId,
    after: { openShift: true },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

/** Open shifts this cleaner could take (no blocking conflict), for the staff app. */
export async function openShiftsFor(staffUserId: string, now = new Date()) {
  const staff = await db.staff.findUnique({ where: { userId: staffUserId }, select: { id: true } });
  if (!staff) return [];
  const jobs = await loadJobs(now, new Date(now.getTime() + 21 * 86_400_000), { openShift: true });
  const claims = await db.openShiftClaim.findMany({
    where: { staffId: staff.id, jobId: { in: jobs.map((j) => j.id) } },
  });
  const out = [];
  for (const j of jobs) {
    if (j.assignments.some((a) => a.staffId === staff.id && a.draft !== "REMOVE")) continue;
    const slot = toSlot(j);
    const { contexts, settings } = await staffContexts(slot.start.toISOString().slice(0, 10), {
      staffIds: [staff.id],
      excludeJobIds: [j.id],
    });
    const c = contexts.get(staff.id);
    if (!c) continue;
    const conflicts = checkAssignment(slot, c, {
      travel: await travelFor([slot, ...c.jobs]),
      bufferMinutes: settings.bufferMinutes,
    });
    if (hasBlocking(conflicts)) continue;
    out.push({
      jobId: j.id,
      number: j.number,
      start: slot.start,
      minutes: slot.minutes,
      windowEnd: effective(j).windowEnd,
      city: j.property.city,
      service: j.service.name,
      claim: claims.find((x) => x.jobId === j.id)?.status ?? null,
      warnings: conflicts.map((x) => x.message),
    });
  }
  return out;
}

export async function claimOpenShift(staffUserId: string, jobId: string) {
  if (!isId(jobId)) return { ok: false as const, error: "Shift not found." };
  const staff = await db.staff.findUnique({
    where: { userId: staffUserId },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!staff) return { ok: false as const, error: "No staff profile." };
  const eligible = (await openShiftsFor(staffUserId)).find((s) => s.jobId === jobId);
  if (!eligible)
    return { ok: false as const, error: "This shift isn't available to you any more." };
  if (eligible.claim) return { ok: false as const, error: "You've already claimed this shift." };
  const needsApproval = await approvalRequired();
  const won = await db
    .$transaction(async (tx) => {
      // First come: the job must still be open (the first claimer flips it closed when no approval is needed).
      const job = await tx.job.findUnique({
        where: { id: jobId },
        select: { openShift: true, status: true },
      });
      if (!job?.openShift) return null;
      const claim = await tx.openShiftClaim.create({
        data: {
          jobId,
          staffId: staff.id,
          status: needsApproval ? "PENDING" : "APPROVED",
          decidedAt: needsApproval ? null : new Date(),
        },
      });
      if (!needsApproval) {
        const { count } = await tx.job.updateMany({
          where: { id: jobId, openShift: true },
          data: { openShift: false },
        });
        if (!count) throw new Error("taken");
        await tx.assignment.create({
          data: { jobId, staffId: staff.id, publishedAt: new Date(), acknowledgedAt: new Date() },
        });
        if (job.status === "CONFIRMED")
          await applyTransition(
            tx,
            jobId,
            "SCHEDULED",
            { kind: "staff", id: staffUserId },
            { metadata: { openShiftClaim: claim.id } },
          );
      }
      return claim;
    })
    .catch((e: Error) => (e.message === "taken" ? null : Promise.reject(e)));
  if (!won) return { ok: false as const, error: "Someone else just took this shift." };
  await notifyStaff({
    permission: "schedule.edit",
    title: `${needsApproval ? "Shift claim to approve" : "Open shift taken"}: J-${eligible.number}`,
    body: `${staff.firstName} ${staff.lastName} · ${fmtDay(eligible.start)}`,
    entity: { type: "Job", id: jobId },
  });
  await logAudit({
    actor: { id: staffUserId },
    action: "CREATE",
    entity: "OpenShiftClaim",
    entityId: won.id,
    after: { jobId, status: won.status },
  });
  return { ok: true as const, status: won.status };
}

export async function decideClaim(
  user: Actor,
  claimId: string,
  approve: boolean,
  ctx: Ctx = {},
): Promise<DispatchResult> {
  if (!can(user, "schedule.edit") || !isId(claimId)) return DENIED;
  const claim = await db.openShiftClaim.findUnique({
    where: { id: claimId },
    include: {
      staff: { select: { userId: true } },
      job: { select: { number: true, status: true, openShift: true } },
    },
  });
  if (!claim || claim.status !== "PENDING")
    return { ok: false, error: "This claim was already decided." };
  await db.$transaction(async (tx) => {
    await tx.openShiftClaim.update({
      where: { id: claimId },
      data: {
        status: approve ? "APPROVED" : "REJECTED",
        decidedById: user.id,
        decidedAt: new Date(),
      },
    });
    if (approve) {
      await tx.assignment.upsert({
        where: { jobId_staffId: { jobId: claim.jobId, staffId: claim.staffId } },
        create: {
          jobId: claim.jobId,
          staffId: claim.staffId,
          publishedAt: new Date(),
          acknowledgedAt: new Date(),
          createdById: user.id,
        },
        update: { draft: null, publishedAt: new Date() },
      });
      await tx.job.update({ where: { id: claim.jobId }, data: { openShift: false } });
      await tx.openShiftClaim.updateMany({
        where: { jobId: claim.jobId, status: "PENDING", id: { not: claimId } },
        data: { status: "REJECTED", decidedById: user.id, decidedAt: new Date() },
      });
      if (claim.job.status === "CONFIRMED")
        await applyTransition(
          tx,
          claim.jobId,
          "SCHEDULED",
          { kind: "user", id: user.id },
          { metadata: { openShiftClaim: claimId } },
        );
    }
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "OpenShiftClaim",
        entityId: claimId,
        after: { status: approve ? "APPROVED" : "REJECTED" },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  await notifyUser(claim.staff.userId, {
    title: approve
      ? `Shift confirmed: J-${claim.job.number}`
      : `Shift claim declined: J-${claim.job.number}`,
    body: approve ? "It's in your schedule." : "The office gave it to someone else.",
    entity: { type: "Job", id: claim.jobId },
    href: "/staff/schedule",
  });
  return { ok: true };
}

export type PreviewRow = Proposal & {
  number: number;
  client: string;
  when: string;
  names: string[];
};

/** Ranked proposals for every under-staffed schedulable job on `ymd` (nothing saved). */
export async function autoAssignPreview(
  user: Actor,
  ymd: string,
): Promise<DispatchResult<{ rows: PreviewRow[] }>> {
  if (!can(user, "schedule.edit") || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return DENIED;
  const jobs = (
    await loadJobs(dayStart(ymd), dayStart(addDaysYmd(ymd, 1)), {
      status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] },
    })
  ).filter((j) => j.assignments.filter((a) => a.draft !== "REMOVE").length < j.teamSize);
  const { contexts, settings } = await staffContexts(ymd);
  const staff = [...contexts.values()];
  const travel = await travelFor([...jobs.map(toSlot), ...staff.flatMap((s) => s.jobs)]);
  const props = autoAssign(
    jobs.map((j) => ({
      ...toSlot(j),
      needed: j.teamSize - j.assignments.filter((a) => a.draft !== "REMOVE").length,
      assignedStaffIds: j.assignments.filter((a) => a.draft !== "REMOVE").map((a) => a.staffId),
    })),
    staff,
    { travel, bufferMinutes: settings.bufferMinutes },
  );
  const name = (id: string) => contexts.get(id)?.name ?? id;
  const rows = props.map((p) => {
    const j = jobs.find((x) => x.id === p.jobId)!;
    const e = effective(j);
    return {
      ...p,
      number: j.number,
      client: j.client.displayName,
      when: formatWindow(e.start, e.windowEnd),
      names: p.staffIds.map(name),
    };
  });
  return { ok: true, rows };
}

/** Save chosen proposals as drafts; each is re-checked (things may have moved since the preview). */
export async function autoAssignApply(
  user: Actor,
  picks: { jobId: string; staffIds: string[] }[],
  ctx: Ctx = {},
): Promise<DispatchResult<{ assigned: number; skipped: string[] }>> {
  if (!can(user, "schedule.edit")) return DENIED;
  let assigned = 0;
  const skipped: string[] = [];
  for (const p of picks.slice(0, 200)) {
    for (const s of p.staffIds.slice(0, 8)) {
      const r = await assignStaff(user, p.jobId, s, { ...ctx, overrideReason: null });
      if (r.ok) assigned++;
      else if ("conflicts" in r && r.conflicts?.every((c) => c.severity === "warning")) {
        // Warnings were visible in the preview; accepting the preview is the override.
        const again = await assignStaff(user, p.jobId, s, {
          ...ctx,
          overrideReason: "Accepted in auto-assign preview",
        });
        if (again.ok) assigned++;
        else skipped.push(p.jobId);
      } else skipped.push(p.jobId);
    }
  }
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Schedule",
    after: { autoAssign: { assigned, skipped: skipped.length } },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, assigned, skipped: [...new Set(skipped)] };
}
