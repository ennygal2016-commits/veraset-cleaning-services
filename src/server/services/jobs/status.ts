/**
 * The one place job statuses change. applyTransition() checks the state machine (lib/job-status),
 * updates with a guard on the current status (so two racing writers can't both win), sets the
 * status timestamp, and writes a JobStatusEvent + audit entry. Creation is logged with logCreated().
 */
import "server-only";

import type { JobStatus, Prisma } from "@prisma/client";

import { checkTransition, STATUS_TIMESTAMP, type JobStatusValue } from "@/lib/job-status";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit, type AuditActor } from "@/server/services/audit";

type Tx = Prisma.TransactionClient;
export type JobActor =
  | { kind: "user"; id: string }
  | { kind: "client"; id: string }
  | { kind: "staff"; id: string }
  | { kind: "system" | "worker" | "webhook" };

const actorFields = (a: JobActor) => ({ actorType: a.kind, actorId: "id" in a ? a.id : null });
const auditActor = (a: JobActor): AuditActor => ("id" in a ? { id: a.id } : a.kind);

export class TransitionError extends Error {}

export type TransitionOptions = {
  reason?: string | null;
  at?: Date;
  /** Extra columns to write in the same update (e.g. cancellationFeeCents). */
  data?: Prisma.JobUncheckedUpdateManyInput;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
};

/** Validates and applies one transition inside `tx`. Throws TransitionError when not allowed or lost a race. */
export async function applyTransition(
  tx: Tx,
  jobId: string,
  to: JobStatusValue,
  actor: JobActor,
  opts: TransitionOptions = {},
) {
  const job = await tx.job.findUnique({ where: { id: jobId }, select: { id: true, status: true } });
  if (!job) throw new TransitionError("Job not found.");
  const check = checkTransition(job.status, to, opts.reason);
  if (!check.ok) throw new TransitionError(check.error);
  const at = opts.at ?? new Date();
  const stamp = STATUS_TIMESTAMP[to];
  const { count } = await tx.job.updateMany({
    where: { id: jobId, status: job.status },
    data: {
      status: to as JobStatus,
      ...(stamp ? { [stamp]: at } : {}),
      ...(to === "CANCELLED" ? { cancelReason: opts.reason?.slice(0, 500) ?? null } : {}),
      ...(to === "CONFIRMED" && job.status === "CANCELLED"
        ? { cancelledAt: null, cancelReason: null, cancellationFeeCents: 0 }
        : {}),
      ...opts.data,
    },
  });
  if (!count)
    throw new TransitionError("The job changed while you were editing it. Refresh and try again.");
  await tx.jobStatusEvent.create({
    data: {
      jobId,
      fromStatus: job.status,
      toStatus: to as JobStatus,
      ...actorFields(actor),
      reason: opts.reason ?? null,
      at,
      metadata: opts.metadata as Prisma.InputJsonValue | undefined,
    },
  });
  await logAudit(
    {
      actor: auditActor(actor),
      action: "UPDATE",
      entity: "Job",
      entityId: jobId,
      before: { status: job.status },
      after: { status: to, ...(opts.metadata ?? {}) },
      reason: opts.reason ?? undefined,
      ip: opts.ip,
      userAgent: opts.userAgent,
    },
    tx,
  );
  return { from: job.status as JobStatusValue, to };
}

/** Timeline entry for newly created jobs (booking, office, quote conversion, plan generation). */
export async function logCreated(
  tx: Tx | typeof db,
  jobIds: string[],
  status: JobStatusValue,
  actor: JobActor,
  reason?: string,
) {
  if (!jobIds.length) return;
  await tx.jobStatusEvent.createMany({
    data: jobIds.map((jobId) => ({
      jobId,
      fromStatus: null,
      toStatus: status as JobStatus,
      ...actorFields(actor),
      reason: reason ?? null,
    })),
  });
}

/** Office action: permission check + transaction + friendly result. */
export async function transitionJob(
  user: Pick<AuthUser, "id" | "permissions">,
  jobId: string,
  to: JobStatusValue,
  opts: TransitionOptions = {},
) {
  if (!can(user, "jobs.edit"))
    return { ok: false as const, error: "You don't have permission to change jobs." };
  try {
    const r = await db.$transaction((tx) =>
      applyTransition(tx, jobId, to, { kind: "user", id: user.id }, opts),
    );
    // Completed / cancelled-with-fee / no-access → invoice (dynamic import: billing imports this module).
    await (await import("@/server/services/billing/invoices")).billAfterTransition(jobId, to);
    if (to === "COMPLETED")
      await (await import("@/server/services/notify/job-events")).notifyJobCompleted(jobId);
    if (to === "CANCELLED")
      await (
        await import("@/server/services/notify/job-events")
      ).emitJobEvent("booking.cancelled", jobId);
    return { ok: true as const, ...r };
  } catch (err) {
    if (err instanceof TransitionError) return { ok: false as const, error: err.message };
    throw err;
  }
}

/** Cancel every job matching `where` (plan pause/end), each through the state machine and logged. */
export async function cancelJobs(
  tx: Tx,
  where: Prisma.JobWhereInput,
  actor: JobActor,
  reason: string,
  at = new Date(),
) {
  const jobs = await tx.job.findMany({
    where: { AND: [where, { status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED"] } }] },
    select: { id: true },
  });
  for (const j of jobs) await applyTransition(tx, j.id, "CANCELLED", actor, { reason, at });
  return jobs.length;
}
