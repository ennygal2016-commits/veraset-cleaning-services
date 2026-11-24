"use server";

/** Dispatch board + job actions: permission gate + request context, then services. */
import { revalidatePath } from "next/cache";

import type { JobStatusValue } from "@/lib/job-status";
import { requestContext } from "@/server/auth/request-context";
import { requirePermission } from "@/server/auth/current-user";
import {
  assignStaff,
  discardDrafts,
  moveJob,
  publish,
  unassignStaff,
  acknowledge,
} from "@/server/services/dispatch";
import {
  autoAssignApply,
  autoAssignPreview,
  claimOpenShift,
  decideClaim,
  postOpenShift,
} from "@/server/services/dispatch-shifts";
import {
  createReclean,
  deleteAttachment,
  overrideJobPrice,
  updateJobFields,
  uploadAttachment,
  type jobFieldsSchema,
  type recleanSchema,
} from "@/server/services/jobs/detail";
import {
  editPlan,
  endPlan,
  pausePlan,
  resumePlan,
  skipVisit,
  type planEditSchema,
} from "@/server/services/jobs/plans";
import { transitionJob } from "@/server/services/jobs/status";
import type { z } from "zod";
import { textArg, uuidArg, ymdArg } from "@/lib/validation/args";
import { logAudit } from "@/server/services/audit";

async function scheduler() {
  return { user: await requirePermission("schedule.edit"), ctx: await requestContext() };
}
async function jobEditor() {
  return { user: await requirePermission("jobs.edit"), ctx: await requestContext() };
}
const refresh = (jobId?: string) => {
  revalidatePath("/admin/schedule");
  if (jobId) revalidatePath(`/admin/jobs/${jobId}`);
};
const done = <R extends { ok: boolean }>(r: R, jobId?: string) => {
  if (r.ok) refresh(jobId);
  return r;
};

// ── Dispatch ──
export async function assignAction(jobId: string, staffId: string, overrideReason?: string | null) {
  const { user, ctx } = await scheduler();
  return done(
    await assignStaff(user, String(jobId), String(staffId), {
      ...ctx,
      overrideReason: overrideReason ? String(overrideReason) : null,
    }),
    String(jobId),
  );
}
export async function unassignAction(jobId: string, staffId: string) {
  const { user, ctx } = await scheduler();
  return done(await unassignStaff(user, String(jobId), String(staffId), ctx), String(jobId));
}
export async function moveAction(
  jobId: string,
  input: {
    start: string;
    minutes?: number;
    fromStaffId?: string | null;
    toStaffId?: string | null;
    overrideReason?: string | null;
  },
) {
  const { user, ctx } = await scheduler();
  return done(await moveJob(user, String(jobId), input, ctx), String(jobId));
}
export async function publishAction() {
  const { user, ctx } = await scheduler();
  return done(await publish(user, ctx));
}
export async function discardAction() {
  const { user, ctx } = await scheduler();
  return done(await discardDrafts(user, ctx));
}
export async function autoAssignPreviewAction(ymd: string) {
  const { user } = await scheduler();
  return autoAssignPreview(user, ymdArg(ymd) ?? "");
}
export async function autoAssignApplyAction(picks: { jobId: string; staffIds: string[] }[]) {
  const { user, ctx } = await scheduler();
  return done(
    await autoAssignApply(
      user,
      Array.isArray(picks)
        ? picks.map((p) => ({ jobId: String(p.jobId), staffIds: (p.staffIds ?? []).map(String) }))
        : [],
      ctx,
    ),
  );
}
export async function postOpenShiftAction(jobId: string) {
  const { user, ctx } = await scheduler();
  return done(await postOpenShift(user, String(jobId), ctx), String(jobId));
}
export async function decideClaimAction(claimId: string, approve: boolean) {
  const { user, ctx } = await scheduler();
  return done(await decideClaim(user, String(claimId), Boolean(approve), ctx));
}

// ── Staff app ──
export async function acknowledgeAction(assignmentId?: string) {
  const user = await requirePermission("staffapp.access");
  const r = await acknowledge(user.id, assignmentId ? uuidArg(assignmentId) : undefined);
  if (r.ok)
    await logAudit({
      actor: user,
      action: "UPDATE",
      entity: "Assignment",
      entityId: assignmentId ? uuidArg(assignmentId) : null,
      reason: assignmentId ? "Shift acknowledged" : "All shifts acknowledged",
    });
  if (r.ok) revalidatePath("/staff");
  return r;
}
export async function claimShiftAction(jobId: string) {
  const user = await requirePermission("staffapp.access");
  const r = await claimOpenShift(user.id, String(jobId));
  if (r.ok) {
    revalidatePath("/staff/open-shifts");
    revalidatePath("/admin/schedule");
  }
  return r;
}

// ── Job detail ──
export async function transitionAction(jobId: string, to: JobStatusValue, reason?: string) {
  const { user, ctx } = await jobEditor();
  return done(
    await transitionJob(user, uuidArg(jobId), to, { reason: textArg(reason, 500) || null, ...ctx }),
    uuidArg(jobId),
  );
}
export async function updateJobAction(jobId: string, input: z.input<typeof jobFieldsSchema>) {
  const { user, ctx } = await jobEditor();
  return done(await updateJobFields(user, String(jobId), input, ctx), String(jobId));
}
export async function overridePriceAction(jobId: string, preTaxCents: number, reason: string) {
  const { user, ctx } = await jobEditor();
  return done(
    await overrideJobPrice(
      user,
      String(jobId),
      Math.round(Number(preTaxCents)),
      String(reason ?? ""),
      ctx,
    ),
    String(jobId),
  );
}
export async function uploadJobFileAction(jobId: string, fd: FormData) {
  const { user, ctx } = await jobEditor();
  const f = fd.get("file");
  if (!(f instanceof File) || !f.size) return { ok: false as const, error: "Choose a file." };
  return done(
    await uploadAttachment(
      user,
      String(jobId),
      { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) },
      ctx,
    ),
    String(jobId),
  );
}
export async function deleteJobFileAction(jobId: string, attachmentId: string) {
  const { user, ctx } = await jobEditor();
  return done(await deleteAttachment(user, String(attachmentId), ctx), String(jobId));
}
export async function recleanAction(input: z.input<typeof recleanSchema>) {
  const { user, ctx } = await jobEditor();
  const r = await createReclean(user, input, ctx);
  if (r.ok) refresh(String(input.originalJobId));
  return r;
}
export async function skipVisitAction(jobId: string, reason: string) {
  const { user, ctx } = await jobEditor();
  return done(await skipVisit(user, String(jobId), String(reason ?? ""), ctx), String(jobId));
}
export async function pausePlanAction(planId: string, resumeOn: string, jobId?: string) {
  const { user, ctx } = await jobEditor();
  return done(await pausePlan(user, String(planId), String(resumeOn), ctx), jobId);
}
export async function resumePlanAction(planId: string, jobId?: string) {
  const { user, ctx } = await jobEditor();
  return done(await resumePlan(user, String(planId), ctx), jobId);
}
export async function endPlanAction(
  planId: string,
  lastVisit: string,
  reason: string,
  jobId?: string,
) {
  const { user, ctx } = await jobEditor();
  return done(
    await endPlan(user, String(planId), String(lastVisit), String(reason ?? ""), ctx),
    jobId,
  );
}
export async function editPlanAction(planId: string, input: z.input<typeof planEditSchema>) {
  const { user, ctx } = await jobEditor();
  return done(await editPlan(user, String(planId), input, ctx), String(input.jobId));
}
