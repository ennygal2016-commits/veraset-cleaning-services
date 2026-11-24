/**
 * CRM writes: move between stages (Lost needs a reason), assign owner, log calls/notes, tasks
 * with reminders, manual (phone) leads. Every write is permission-checked and audited.
 */
import "server-only";

import { z } from "zod";

import { checkMove, STATUS_LABEL, type Pipeline } from "@/lib/pipeline";
import { normalizePostal } from "@/lib/postal";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { enqueue } from "@/server/jobs/queues";
import { logAudit } from "@/server/services/audit";
import { notifyUser } from "@/server/services/notifications";

import { leadSlaDueAt } from "./sla";

type Actor = Pick<AuthUser, "id" | "permissions"> & { name?: string | null };
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type ActionResult<T = object> =
  ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string> };

const DENIED = { ok: false as const, error: "You don't have permission to change leads." };
const uuid = z.uuid();
const fieldErrors = (e: z.ZodError) =>
  Object.fromEntries(e.issues.map((i) => [String(i.path[0]), i.message]));

async function editable(user: Actor, leadId: string) {
  if (!can(user, "leads.edit") || !uuid.safeParse(leadId).success) return null;
  const lead = await db.lead.findFirst({ where: { id: leadId, deletedAt: null } });
  if (!lead) return null;
  if (lead.pipeline === "HIRING" && !can(user, "staff.view")) return null;
  return lead;
}

/** The first call/email/SMS (or leaving New) stops the response-SLA clock. */
export function firstResponse(
  lead: { firstRespondedAt: Date | null },
  now: Date,
): { firstRespondedAt?: Date } {
  return lead.firstRespondedAt ? {} : { firstRespondedAt: now };
}

export async function moveLead(
  user: Actor,
  leadId: string,
  to: string,
  lostReason: string | null,
  ctx: Ctx = {},
): Promise<ActionResult> {
  const lead = await editable(user, leadId);
  if (!lead) return DENIED;
  const check = checkMove(lead, to, lostReason);
  if (!check.ok) return check;
  const now = ctx.now ?? new Date();
  const labels = STATUS_LABEL[lead.pipeline as Pipeline];
  const reason = to === "LOST" ? lostReason!.trim().slice(0, 300) : null;
  await db.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        status: to as never,
        lostReason: to === "LOST" ? reason : null,
        ...(lead.status === "NEW" ? firstResponse(lead, now) : {}),
        ...(to !== "NEW" && !lead.ownerId ? { ownerId: user.id } : {}), // whoever works it first owns it
      },
    });
    await tx.leadActivity.create({
      data: {
        leadId: lead.id,
        type: "STATUS_CHANGE",
        actorId: user.id,
        occurredAt: now,
        body: `${labels[lead.status as keyof typeof labels] ?? lead.status} → ${labels[to as keyof typeof labels]}${reason ? `: ${reason}` : ""}`,
        metadata: { from: lead.status, to },
      },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "UPDATE",
        entity: "Lead",
        entityId: lead.id,
        before: { status: lead.status },
        after: { status: to, lostReason: reason },
        reason: reason ?? undefined,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  return { ok: true };
}

export async function assignOwner(
  user: Actor,
  leadId: string,
  ownerId: string | null,
  ctx: Ctx = {},
): Promise<ActionResult> {
  const lead = await editable(user, leadId);
  if (!lead) return DENIED;
  if (ownerId && !uuid.safeParse(ownerId).success) return { ok: false, error: "Choose an owner." };
  const owner = ownerId
    ? await db.user.findFirst({
        where: { id: ownerId, status: "ACTIVE", deletedAt: null },
        select: { id: true, name: true },
      })
    : null;
  if (ownerId && !owner) return { ok: false, error: "That user can't own leads." };
  await db.lead.update({
    where: { id: lead.id },
    data: {
      ownerId: owner?.id ?? null,
      activities: {
        create: {
          type: "NOTE",
          actorId: user.id,
          body: owner ? `Assigned to ${owner.name ?? "a team member"}` : "Owner removed",
        },
      },
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Lead",
    entityId: lead.id,
    before: { ownerId: lead.ownerId },
    after: { ownerId: owner?.id ?? null },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  if (owner && owner.id !== user.id) {
    await notifyUser(owner.id, {
      title: `Lead assigned to you: ${lead.companyName ?? `${lead.firstName} ${lead.lastName ?? ""}`.trim()}`,
      body: `Assigned by ${user.name ?? "a colleague"}`,
      entity: { type: "Lead", id: lead.id },
    });
  }
  return { ok: true };
}

export const activitySchema = z.object({
  type: z.enum(["CALL", "NOTE", "MEETING"]),
  body: z.string().trim().min(2, "Add a short note").max(2000),
  outcome: z.enum(["connected", "voicemail", "no_answer", "wrong_number"]).optional(),
  durationMinutes: z.coerce.number().int().min(0).max(600).optional(),
});

export async function logActivity(
  user: Actor,
  leadId: string,
  raw: z.input<typeof activitySchema>,
  ctx: Ctx = {},
): Promise<ActionResult> {
  const lead = await editable(user, leadId);
  if (!lead) return DENIED;
  const parsed = activitySchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: "Check the activity.", fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const now = ctx.now ?? new Date();
  const outcome = d.outcome
    ? {
        connected: "Connected",
        voicemail: "Left voicemail",
        no_answer: "No answer",
        wrong_number: "Wrong number",
      }[d.outcome]
    : null;
  const act = await db.leadActivity.create({
    data: {
      leadId: lead.id,
      type: d.type,
      actorId: user.id,
      occurredAt: now,
      body: outcome ? `${outcome} — ${d.body}` : d.body,
      metadata:
        d.type === "CALL"
          ? { outcome: d.outcome ?? null, durationMinutes: d.durationMinutes ?? null }
          : undefined,
    },
  });
  // A call is a response; a note is not.
  if (d.type === "CALL")
    await db.lead.update({
      where: { id: lead.id },
      data: {
        ...firstResponse(lead, now),
        ...(lead.status === "NEW" ? { status: "CONTACTED" } : {}),
        ...(!lead.ownerId ? { ownerId: user.id } : {}),
      },
    });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "LeadActivity",
    entityId: act.id,
    after: { leadId: lead.id, type: d.type },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export const taskSchema = z.object({
  title: z.string().trim().min(2, "Name the task").max(200),
  dueAt: z.coerce.date({ message: "Pick a due date" }),
  remindMinutesBefore: z.coerce.number().int().min(-1).max(10_080).default(60), // -1 = no reminder
  assigneeId: z.uuid().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export async function addTask(
  user: Actor,
  leadId: string,
  raw: z.input<typeof taskSchema>,
  ctx: Ctx = {},
): Promise<ActionResult> {
  const lead = await editable(user, leadId);
  if (!lead) return DENIED;
  const parsed = taskSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: "Check the task.", fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const now = ctx.now ?? new Date();
  const remindAt =
    d.remindMinutesBefore >= 0
      ? new Date(Math.max(now.getTime(), d.dueAt.getTime() - d.remindMinutesBefore * 60_000))
      : null;
  const task = await db.task.create({
    data: {
      leadId: lead.id,
      title: d.title,
      notes: d.notes || null,
      dueAt: d.dueAt,
      remindAt,
      assigneeId: d.assigneeId ?? lead.ownerId ?? user.id,
      createdById: user.id,
    },
  });
  if (remindAt) await scheduleTaskReminder(task.id, remindAt, now);
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "Task",
    entityId: task.id,
    after: { leadId: lead.id, title: d.title, dueAt: d.dueAt, remindAt },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export async function scheduleTaskReminder(taskId: string, remindAt: Date, now = new Date()) {
  await enqueue(
    "task.reminder",
    { taskId, remindAt: remindAt.toISOString() },
    {
      jobId: `task-${taskId}-${remindAt.getTime()}`,
      delay: Math.max(0, remindAt.getTime() - now.getTime()),
    },
  );
}

export async function completeTask(
  user: Actor,
  taskId: string,
  done: boolean,
  ctx: Ctx = {},
): Promise<ActionResult> {
  if (!can(user, "leads.edit") || !uuid.safeParse(taskId).success) return DENIED;
  const task = await db.task.findFirst({
    where: { id: taskId, deletedAt: null, leadId: { not: null } },
  });
  if (!task) return { ok: false, error: "Task not found." };
  await db.task.update({
    where: { id: task.id },
    data: done
      ? { status: "DONE", completedAt: ctx.now ?? new Date() }
      : { status: "OPEN", completedAt: null },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Task",
    entityId: task.id,
    before: { status: task.status },
    after: { status: done ? "DONE" : "OPEN" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}

export const newLeadSchema = z
  .object({
    firstName: z.string().trim().min(1, "Enter a first name").max(80),
    lastName: z.string().trim().max(80).optional(),
    companyName: z.string().trim().max(120).optional(),
    email: z.union([z.literal(""), z.email("Enter a valid email")]).optional(),
    phone: z.string().trim().max(30).optional(),
    source: z.enum(["PHONE", "CHAT", "REFERRAL", "GOOGLE_LSA", "FACEBOOK", "OTHER"]),
    serviceId: z.union([z.literal(""), z.uuid()]).optional(),
    propertyType: z
      .enum([
        "HOUSE",
        "TOWNHOUSE",
        "CONDO",
        "APARTMENT",
        "OFFICE",
        "RETAIL",
        "CLINIC",
        "COMMERCIAL",
        "OTHER",
      ])
      .optional(),
    postalCode: z
      .string()
      .trim()
      .max(10)
      .optional()
      .refine((v) => !v || normalizePostal(v) !== null, "Enter a valid postal code"),
    estimatedValue: z.coerce.number().min(0).max(1_000_000).optional(),
    message: z.string().trim().max(2000).optional(),
  })
  .refine((d) => d.email || d.phone, { message: "Add an email or phone number", path: ["email"] });

/** Phone/chat/referral leads typed in by the office. */
export async function createLead(
  user: Actor,
  raw: z.input<typeof newLeadSchema>,
  ctx: Ctx = {},
): Promise<ActionResult<{ leadId: string }>> {
  if (!can(user, "leads.edit")) return DENIED;
  const parsed = newLeadSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: "Check the lead details.", fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const now = ctx.now ?? new Date();
  const lead = await db.lead.create({
    data: {
      source: d.source,
      firstName: d.firstName,
      lastName: d.lastName || null,
      companyName: d.companyName || null,
      email: d.email ? d.email.toLowerCase() : null,
      phone: d.phone || null,
      serviceId: d.serviceId || null,
      propertyType: d.propertyType ?? null,
      postalCode: d.postalCode ? normalizePostal(d.postalCode) : null,
      estimatedValueCents: d.estimatedValue != null ? Math.round(d.estimatedValue * 100) : null,
      message: d.message || null,
      // They called us: the conversation is the first response.
      ...(d.source === "PHONE" ? { firstRespondedAt: now } : { slaDueAt: await leadSlaDueAt(now) }),
      ownerId: user.id,
      createdById: user.id,
      activities: {
        create: {
          type: "NOTE",
          actorId: user.id,
          body: `Lead added by ${user.name ?? "the office"} (${d.source.toLowerCase().replace(/_/g, " ")})`,
        },
      },
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "Lead",
    entityId: lead.id,
    after: { source: d.source },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, leadId: lead.id };
}
