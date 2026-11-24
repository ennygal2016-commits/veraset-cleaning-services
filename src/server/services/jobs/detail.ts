/**
 * Job detail: read everything for the page, edit fields (checklist, duration, instructions,
 * internal notes, add-ons), price override (pricing.override + reason), attachments, and re-clean
 * jobs (from a ticket or the original job; linked, non-billable by default, claim-window checked).
 */
import "server-only";

import { randomUUID } from "node:crypto";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { pct } from "@/lib/money";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  attachmentContentOk,
} from "@/server/integrations/attachments";
import { putPrivateObject } from "@/server/integrations/storage";
import { logAudit } from "@/server/services/audit";
import { taxRate } from "@/server/services/pricing";
import { addDaysYmd, torontoYmd } from "@/server/services/pricing-time";

import { logCreated } from "./status";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type JobResult<T = object> =
  ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string> };

const DENIED = { ok: false as const, error: "You don't have permission to change jobs." };
const isId = (v: string) => z.uuid().safeParse(v).success;
const LOCKED = ["COMPLETED", "INVOICED", "PAID", "CANCELLED", "NO_ACCESS"];

export async function getJobDetail(id: string) {
  if (!isId(id)) return null;
  return db.job.findFirst({
    where: { id },
    include: {
      client: { select: { id: true, displayName: true, status: true, phone: true, email: true } },
      property: {
        select: {
          id: true,
          label: true,
          line1: true,
          line2: true,
          city: true,
          postalCode: true,
          entryMethod: true,
          hasPets: true,
          petNotes: true,
          hazards: true,
          parkingNotes: true,
          accessCodeEnc: true,
          alarmCodeEnc: true,
          accessNotesEnc: true,
          zone: { select: { name: true } },
        },
      },
      service: { select: { id: true, name: true, requiredSkill: true, taxable: true } },
      plan: {
        select: {
          id: true,
          frequency: true,
          status: true,
          rrule: true,
          startDate: true,
          windowStartMinute: true,
        },
      },
      checklistTemplate: { select: { id: true, name: true } },
      addOns: { include: { addOn: { select: { id: true, name: true } } } },
      assignments: {
        include: {
          staff: {
            select: { id: true, firstName: true, lastName: true, preferredName: true, phone: true },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      team: { select: { id: true, name: true } },
      statusEvents: { orderBy: { at: "asc" } },
      attachments: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
      recleans: { select: { id: true, number: true, status: true, windowStart: true } },
      recleanOf: { select: { id: true, number: true, status: true, completedAt: true } },
      tickets: {
        where: { deletedAt: null },
        select: {
          id: true,
          number: true,
          subject: true,
          type: true,
          status: true,
          recleanJobId: true,
          createdAt: true,
        },
      },
      invoice: { select: { id: true, number: true, status: true } },
    },
  });
}
export type JobDetail = NonNullable<Awaited<ReturnType<typeof getJobDetail>>>;

export const jobFieldsSchema = z.object({
  checklistTemplateId: z
    .union([z.literal(""), z.uuid()])
    .optional()
    .transform((v) => v || null),
  estimatedMinutes: z.coerce.number().int().min(15, "At least 15 minutes").max(720),
  teamSize: z.coerce.number().int().min(1).max(8),
  instructions: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .transform((v) => v || null),
  internalNotes: z
    .string()
    .trim()
    .max(4000)
    .optional()
    .transform((v) => v || null),
  addOnIds: z.array(z.uuid()).max(20).default([]),
});

/** Field edits; add-on changes adjust the pre-tax price by the add-on prices and HST is recalculated. */
export async function updateJobFields(
  user: Actor,
  jobId: string,
  raw: z.input<typeof jobFieldsSchema>,
  ctx: Ctx = {},
): Promise<JobResult> {
  if (!can(user, "jobs.edit") || !isId(jobId)) return DENIED;
  const parsed = jobFieldsSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the job details.",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const d = parsed.data;
  const job = await db.job.findUnique({
    where: { id: jobId },
    include: { addOns: true, service: { select: { taxable: true } } },
  });
  if (!job) return { ok: false, error: "Job not found." };
  const addOnsChanged =
    JSON.stringify([...job.addOns.map((a) => a.addOnId)].sort()) !==
    JSON.stringify([...d.addOnIds].sort());
  if (addOnsChanged && LOCKED.includes(job.status))
    return { ok: false, error: "Add-ons can't change after the visit is done or cancelled." };
  const addOns = await db.addOn.findMany({ where: { id: { in: d.addOnIds } } });
  if (addOns.length !== d.addOnIds.length)
    return { ok: false, error: "Choose add-ons from the catalogue." };
  const removed = job.addOns.filter((a) => !d.addOnIds.includes(a.addOnId));
  const added = addOns.filter((a) => !job.addOns.some((x) => x.addOnId === a.id));
  const delta =
    added.reduce((s, a) => s + a.priceCents, 0) -
    removed.reduce((s, a) => s + a.priceCents * a.quantity, 0);
  const preTax = Math.max(0, job.subtotalCents - job.discountCents + job.surchargeCents + delta);
  const money = addOnsChanged
    ? {
        subtotalCents: job.subtotalCents + delta,
        taxCents: job.service.taxable ? pct(preTax, await taxRate()) : 0,
      }
    : {};
  await db.$transaction(async (tx) => {
    if (addOnsChanged) {
      await tx.jobAddOn.deleteMany({
        where: { jobId, addOnId: { in: removed.map((r) => r.addOnId) } },
      });
      if (added.length)
        await tx.jobAddOn.createMany({
          data: added.map((a) => ({
            jobId,
            addOnId: a.id,
            priceCents: a.priceCents,
            extraMinutes: a.extraMinutes ?? 0,
          })),
        });
    }
    const totals = addOnsChanged ? { ...money, totalCents: preTax + (money.taxCents ?? 0) } : {};
    await tx.job.update({
      where: { id: jobId },
      data: {
        checklistTemplateId: d.checklistTemplateId,
        estimatedMinutes: d.estimatedMinutes,
        teamSize: d.teamSize,
        instructions: d.instructions,
        internalNotes: d.internalNotes,
        ...totals,
      },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "Job",
        entityId: jobId,
        before: {
          estimatedMinutes: job.estimatedMinutes,
          checklistTemplateId: job.checklistTemplateId,
          addOns: job.addOns.map((a) => a.addOnId),
          totalCents: job.totalCents,
        },
        after: {
          estimatedMinutes: d.estimatedMinutes,
          checklistTemplateId: d.checklistTemplateId,
          addOns: d.addOnIds,
          ...totals,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  return { ok: true };
}

/** Override the pre-tax price (HST recalculated). The engine/previous total stays in pricingSnapshot.override. */
export async function overrideJobPrice(
  user: Actor,
  jobId: string,
  preTaxCents: number,
  reason: string,
  ctx: Ctx = {},
): Promise<JobResult> {
  if (!can(user, "jobs.edit") || !can(user, "pricing.override") || !isId(jobId))
    return { ok: false, error: "You don't have permission to override prices." };
  if (!Number.isInteger(preTaxCents) || preTaxCents < 0 || preTaxCents > 10_000_000)
    return { ok: false, error: "Enter a valid price." };
  if (reason.trim().length < 3)
    return {
      ok: false,
      error: "Give a reason for the override.",
      fieldErrors: { reason: "Required" },
    };
  const job = await db.job.findUnique({
    where: { id: jobId },
    include: { service: { select: { taxable: true } } },
  });
  if (!job) return { ok: false, error: "Job not found." };
  if (["INVOICED", "PAID"].includes(job.status))
    return { ok: false, error: "This job is already invoiced; adjust the invoice instead." };
  const taxCents = job.service.taxable ? pct(preTaxCents, await taxRate()) : 0;
  const snapshot = {
    ...((job.pricingSnapshot as Record<string, unknown>) ?? {}),
    override: {
      preTaxCents,
      reason: reason.trim(),
      byUserId: user.id,
      previousTotalCents: job.totalCents,
      at: new Date().toISOString(),
    },
  };
  await db.job.update({
    where: { id: jobId },
    data: {
      subtotalCents: preTaxCents,
      discountCents: 0,
      surchargeCents: 0,
      taxCents,
      totalCents: preTaxCents + taxCents,
      pricingSnapshot: snapshot as Prisma.InputJsonValue,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Job",
    entityId: jobId,
    before: { totalCents: job.totalCents },
    after: { priceOverride: preTaxCents, totalCents: preTaxCents + taxCents },
    reason: reason.trim(),
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function uploadAttachment(
  user: Actor,
  jobId: string,
  file: { name: string; type: string; bytes: Uint8Array },
  ctx: Ctx = {},
): Promise<JobResult> {
  if (!can(user, "jobs.edit") || !isId(jobId)) return DENIED;
  const ext = ATTACHMENT_TYPES[file.type];
  if (!ext) return { ok: false, error: "Upload a PDF, image, CSV, Word or Excel file." };
  if (file.bytes.byteLength > MAX_ATTACHMENT_BYTES)
    return { ok: false, error: "Files must be 10 MB or smaller." };
  if (!attachmentContentOk(file.type, file.bytes))
    return { ok: false, error: "That file's contents don't match its type." };
  if (!(await db.job.findUnique({ where: { id: jobId }, select: { id: true } })))
    return { ok: false, error: "Job not found." };
  const key = `jobs/${jobId}/${randomUUID()}.${ext}`;
  await putPrivateObject(key, file.bytes, file.type);
  const row = await db.jobAttachment.create({
    data: {
      jobId,
      name: file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 200) || `file.${ext}`,
      storageKey: key,
      contentType: file.type,
      sizeBytes: file.bytes.byteLength,
      uploadedById: user.id,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "JobAttachment",
    entityId: row.id,
    after: { jobId, name: row.name },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function deleteAttachment(
  user: Actor,
  attachmentId: string,
  ctx: Ctx = {},
): Promise<JobResult> {
  if (!can(user, "jobs.edit") || !isId(attachmentId)) return DENIED;
  const { count } = await db.jobAttachment.updateMany({
    where: { id: attachmentId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (!count) return { ok: false, error: "Attachment not found." };
  await logAudit({
    actor: { id: user.id },
    action: "DELETE",
    entity: "JobAttachment",
    entityId: attachmentId,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export const recleanSchema = z.object({
  originalJobId: z.uuid(),
  ticketId: z.union([z.literal(""), z.uuid()]).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  /** Needed when the claim came in after the re-clean window */
  overrideReason: z.string().trim().max(300).optional(),
  billable: z.boolean().default(false),
});

/** Claim window: re-clean requests within N hours of completion (Setting "policy.reclean"). Pure. */
export function withinClaimWindow(completedAt: Date | null, claimedAt: Date, hours: number) {
  return (
    Boolean(completedAt) &&
    claimedAt.getTime() - completedAt!.getTime() <= hours * 3_600_000 &&
    claimedAt >= completedAt!
  );
}

export async function createReclean(
  user: Actor,
  raw: z.input<typeof recleanSchema>,
  ctx: Ctx = {},
): Promise<JobResult<{ jobId: string }>> {
  if (!can(user, "jobs.edit")) return DENIED;
  const parsed = recleanSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the re-clean." };
  const d = parsed.data;
  const now = ctx.now ?? new Date();
  const original = await db.job.findUnique({ where: { id: d.originalJobId } });
  if (!original) return { ok: false, error: "Original job not found." };
  if (!["COMPLETED", "INVOICED", "PAID"].includes(original.status))
    return { ok: false, error: "Only completed visits can be re-cleaned." };
  if (original.isReclean)
    return { ok: false, error: "This is already a re-clean. Re-clean the original visit instead." };
  const ticket = d.ticketId
    ? await db.ticket.findFirst({ where: { id: d.ticketId, deletedAt: null } })
    : null;
  if (d.ticketId && (!ticket || (ticket.jobId && ticket.jobId !== original.id)))
    return { ok: false, error: "That ticket isn't about this visit." };
  if (ticket?.recleanJobId)
    return { ok: false, error: "A re-clean was already created for this ticket." };
  const policy = ((await db.setting.findUnique({ where: { key: "policy.reclean" } }))?.value ??
    {}) as { claimWindowHours?: number; billable?: boolean };
  const hours = policy.claimWindowHours ?? 24;
  const inWindow = withinClaimWindow(original.completedAt, ticket?.createdAt ?? now, hours);
  if (!inWindow && !d.overrideReason)
    return {
      ok: false,
      error: `The claim came in more than ${hours} h after the visit was completed. Give a reason to override.`,
      fieldErrors: { overrideReason: "Required outside the claim window" },
    };
  if (d.date < torontoYmd(now) || d.date > addDaysYmd(torontoYmd(now), 60))
    return { ok: false, error: "Pick a date in the next 60 days." };
  const offset =
    original.windowStart.getTime() -
    new Date(`${original.serviceDate.toISOString().slice(0, 10)}T00:00:00Z`).getTime();
  const windowStart = new Date(new Date(`${d.date}T00:00:00Z`).getTime() + offset);
  const billable = d.billable || policy.billable === true;

  const job = await db.$transaction(async (tx) => {
    const j = await tx.job.create({
      data: {
        clientId: original.clientId,
        propertyId: original.propertyId,
        serviceId: original.serviceId,
        status: "CONFIRMED",
        confirmedAt: now,
        serviceDate: new Date(`${d.date}T00:00:00Z`),
        windowStart,
        windowEnd: new Date(
          windowStart.getTime() + (original.windowEnd.getTime() - original.windowStart.getTime()),
        ),
        estimatedMinutes: Math.max(60, Math.round(original.estimatedMinutes / 2 / 15) * 15),
        teamSize: original.teamSize,
        frequency: "ONE_TIME",
        bedrooms: original.bedrooms,
        bathrooms: original.bathrooms,
        sizeBand: original.sizeBand,
        hasPets: original.hasPets,
        checklistTemplateId: original.checklistTemplateId,
        subtotalCents: billable ? original.subtotalCents : 0,
        taxCents: billable ? original.taxCents : 0,
        totalCents: billable ? original.totalCents : 0,
        pricingSnapshot: {
          source: "reclean",
          originalJobId: original.id,
          billable,
        } as Prisma.InputJsonValue,
        billable,
        isReclean: true,
        recleanOfId: original.id,
        createdById: user.id,
        internalNotes: [
          ticket
            ? `Re-clean for ticket T-${ticket.number}: ${ticket.subject}`
            : `Re-clean of J-${original.number}`,
          d.overrideReason ? `Outside claim window — ${d.overrideReason}` : null,
        ]
          .filter(Boolean)
          .join("\n"),
        instructions: original.instructions,
      },
    });
    if (ticket) await tx.ticket.update({ where: { id: ticket.id }, data: { recleanJobId: j.id } });
    await logCreated(
      tx,
      [j.id],
      "CONFIRMED",
      { kind: "user", id: user.id },
      `Re-clean of J-${original.number}`,
    );
    await logAudit(
      {
        actor: { id: user.id },
        action: "CREATE",
        entity: "Job",
        entityId: j.id,
        after: { recleanOf: original.id, ticketId: ticket?.id ?? null, billable, date: d.date },
        reason: d.overrideReason,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return j;
  });
  return { ok: true, jobId: job.id };
}
