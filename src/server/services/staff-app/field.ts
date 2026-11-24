/**
 * Staff app field operations, all scoped to the signed-in cleaner's published assignment:
 * "I'm on my way" (EN_ROUTE + ETA SMS from the business number), the audited access-code reveal
 * (job day, assigned, after on-my-way or check-in), checklist ticks and team-lead reassignment,
 * issue reports (Incident + Ticket), and masked client contact (calls/SMS relay through Twilio —
 * staff never see client numbers, clients never see staff numbers).
 */
import "server-only";

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { env } from "@/env";
import { decryptOptional } from "@/server/crypto";
import { db } from "@/server/db";
import { OUTBOX_DIR } from "@/server/integrations/email";
import { sendSms, toE164 } from "@/server/integrations/sms";
import { notifyOnTheWay } from "@/server/services/notify/job-events";
import { slaDueFor } from "@/server/services/support/policy";
import { logAudit } from "@/server/services/audit";
import { applyTransition, TransitionError } from "@/server/services/jobs/status";
import { notifyStaff } from "@/server/services/notifications";
import { torontoYmd } from "@/server/services/pricing-time";
import type { StaffResult } from "@/server/services/staff/time";

type Ctx = { ip?: string | null; userAgent?: string | null };
const isId = (v: string) => z.uuid().safeParse(v).success;

/** The cleaner's published assignment on a job (null = not theirs). */
export async function crewAssignment(userId: string, jobId: string) {
  if (!isId(jobId)) return null;
  const staff = await db.staff.findUnique({
    where: { userId },
    select: { id: true, firstName: true, preferredName: true, phone: true },
  });
  if (!staff) return null;
  const a = await db.assignment.findFirst({
    where: { jobId, staffId: staff.id, publishedAt: { not: null } },
    select: {
      id: true,
      role: true,
      job: {
        select: {
          id: true,
          number: true,
          status: true,
          windowStart: true,
          clientId: true,
          propertyId: true,
          property: { select: { line1: true } },
        },
      },
    },
  });
  return a ? { ...a, staff } : null;
}

const firstName = (s: { preferredName: string | null; firstName: string }) =>
  s.preferredName ?? s.firstName;

// ── On my way ──
const etaSchema = z.coerce.number().int().min(1).max(240);

export async function onMyWay(
  userId: string,
  jobId: string,
  input: { etaMinutes?: unknown; at?: Date | string | null },
  now = new Date(),
): Promise<StaffResult<{ smsSent: number }>> {
  const a = await crewAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  const eta = etaSchema.safeParse(input.etaMinutes ?? 20);
  if (!eta.success) return { ok: false, error: "ETA must be between 1 and 240 minutes." };
  if (torontoYmd(a.job.windowStart) !== torontoYmd(now))
    return { ok: false, error: "You can only start today's visits." };
  if (a.job.status === "EN_ROUTE" || a.job.status === "IN_PROGRESS")
    return { ok: true, smsSent: 0 }; // a crewmate already said so
  if (a.job.status !== "SCHEDULED") return { ok: false, error: "This visit can't be started." };
  const at = input.at ? new Date(input.at) : now;
  const when = Number.isNaN(at.getTime()) || at > now ? now : at;
  try {
    await db.$transaction((tx) =>
      applyTransition(
        tx,
        jobId,
        "EN_ROUTE",
        { kind: "staff", id: userId },
        { at: when, metadata: { etaMinutes: eta.data } },
      ),
    );
  } catch (err) {
    if (err instanceof TransitionError) return { ok: false, error: err.message };
    throw err;
  }
  // Clients who chose "team on the way" texts get one through the notification engine (quiet-hours exempt).
  const smsSent = await notifyOnTheWay(jobId, eta.data, now);
  return { ok: true, smsSent };
}

// ── Access codes ──
/** Why the reveal is (not) allowed right now — pure, shared with the UI. */
export function accessRevealCheck(
  job: { status: string; windowStart: Date | string },
  now = new Date(),
): { ok: true } | { ok: false; error: string } {
  if (torontoYmd(new Date(job.windowStart)) !== torontoYmd(now))
    return { ok: false, error: "Access details are only available on the day of the visit." };
  if (job.status !== "EN_ROUTE" && job.status !== "IN_PROGRESS")
    return { ok: false, error: "Tap “I'm on my way” or check in to see access details." };
  return { ok: true };
}

export async function revealAccessForStaff(
  userId: string,
  jobId: string,
  ctx: Ctx = {},
  now = new Date(),
): Promise<
  StaffResult<{ accessCode: string | null; alarmCode: string | null; accessNotes: string | null }>
> {
  const a = await crewAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  const check = accessRevealCheck(a.job, now);
  if (!check.ok) return check;
  const p = await db.property.findUnique({
    where: { id: a.job.propertyId },
    select: { id: true, accessCodeEnc: true, alarmCodeEnc: true, accessNotesEnc: true },
  });
  if (!p) return { ok: false, error: "Property not found." };
  const fields = (["accessCode", "alarmCode", "accessNotes"] as const).filter((f) => p[`${f}Enc`]);
  await logAudit({
    actor: { id: userId },
    action: "REVEAL",
    entity: "Property",
    entityId: p.id,
    after: { jobId, fields, via: "staff-app" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return {
    ok: true,
    accessCode: decryptOptional(p.accessCodeEnc, "Property.accessCode"),
    alarmCode: decryptOptional(p.alarmCodeEnc, "Property.alarmCode"),
    accessNotes: decryptOptional(p.accessNotesEnc, "Property.accessNotes"),
  };
}

// ── Checklist ──
const tickSchema = z.object({
  taskId: z.uuid(),
  status: z.enum(["PENDING", "DONE", "SKIPPED", "NOT_APPLICABLE"]),
  note: z.string().trim().max(500).nullish(),
});

/**
 * Tick/untick a task. Offline conflicts: last write wins in server arrival order — the row's
 * updatedAt is the server timestamp returned to every device on the next snapshot.
 */
export async function tickTask(
  userId: string,
  jobId: string,
  raw: unknown,
): Promise<StaffResult<{ updatedAt: string }>> {
  const a = await crewAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  const d = tickSchema.safeParse(raw);
  if (!d.success) return { ok: false, error: "Invalid task update." };
  if (!["EN_ROUTE", "IN_PROGRESS", "SCHEDULED"].includes(a.job.status))
    return { ok: false, error: "This visit is closed." };
  const done = d.data.status !== "PENDING";
  const { count } = await db.jobChecklistResult.updateMany({
    where: { id: d.data.taskId, jobId },
    data: {
      status: d.data.status,
      ...(d.data.note !== undefined ? { note: d.data.note || null } : {}),
      completedAt: done ? new Date() : null,
      completedById: done ? a.staff.id : null,
    },
  });
  if (!count) return { ok: false, error: "Task not found." };
  const row = await db.jobChecklistResult.findUniqueOrThrow({
    where: { id: d.data.taskId },
    select: { updatedAt: true },
  });
  return { ok: true, updatedAt: row.updatedAt.toISOString() };
}

/** Team lead: hand a task to a crew member on the same visit (null = whole crew). */
export async function reassignTask(
  userId: string,
  jobId: string,
  taskId: string,
  staffId: string | null,
): Promise<StaffResult> {
  const a = await crewAssignment(userId, jobId);
  if (!a || a.role !== "LEAD")
    return { ok: false, error: "Only the team lead on this visit can reassign tasks." };
  if (!isId(taskId) || (staffId && !isId(staffId))) return { ok: false, error: "Invalid task." };
  if (
    staffId &&
    !(await db.assignment.count({ where: { jobId, staffId, publishedAt: { not: null } } }))
  )
    return { ok: false, error: "That person isn't on this visit." };
  const { count } = await db.jobChecklistResult.updateMany({
    where: { id: taskId, jobId },
    data: { assignedStaffId: staffId },
  });
  if (!count) return { ok: false, error: "Task not found." };
  await logAudit({
    actor: { id: userId },
    action: "UPDATE",
    entity: "JobChecklistResult",
    entityId: taskId,
    after: { assignedStaffId: staffId },
  });
  return { ok: true };
}

// ── Issues ──
export const ISSUE_KINDS = {
  damage: "Damage",
  no_access: "No access",
  safety: "Safety concern",
} as const;
const issueSchema = z.object({
  kind: z.enum(["damage", "no_access", "safety"]),
  description: z.string().trim().min(5, "Describe what happened.").max(2000),
  photoOpIds: z.array(z.string().max(64)).max(10).optional(),
});

export async function reportIssue(
  userId: string,
  jobId: string,
  raw: unknown,
  now = new Date(),
): Promise<StaffResult<{ incidentId: string; ticketNumber: number }>> {
  const a = await crewAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  const d = issueSchema.safeParse(raw);
  if (!d.success) return { ok: false, error: d.error.issues[0]?.message ?? "Invalid report." };
  const { kind, description } = d.data;
  const label = ISSUE_KINDS[kind];
  const { incident, ticket } = await db.$transaction(async (tx) => {
    const ticket = await tx.ticket.create({
      data: {
        type: kind === "damage" ? "DAMAGE" : "GENERAL",
        priority: kind === "safety" ? "URGENT" : "HIGH",
        channel: "STAFF_APP",
        subject: `${label} reported on J-${a.job.number}`,
        clientId: a.job.clientId,
        propertyId: a.job.propertyId,
        jobId,
        staffId: a.staff.id,
        createdById: userId,
        slaDueAt: await slaDueFor(
          kind === "damage" ? "DAMAGE" : "GENERAL",
          kind === "safety" ? "URGENT" : "HIGH",
          now,
          tx,
        ),
        lastMessageAt: now,
        messages: {
          create: {
            authorType: "STAFF",
            authorId: userId,
            body: description,
            isInternal: true,
            channel: "STAFF_APP",
          },
        },
      },
    });
    const incident = await tx.incident.create({
      data: {
        type: kind === "damage" ? "DAMAGE" : kind === "no_access" ? "LOCKOUT" : "OTHER",
        jobId,
        propertyId: a.job.propertyId,
        staffId: a.staff.id,
        ticketId: ticket.id,
        description: kind === "safety" ? `Safety: ${description}` : description,
        occurredAt: now,
        createdById: userId,
      },
    });
    if (d.data.photoOpIds?.length)
      await tx.jobPhoto.updateMany({
        where: { jobId, clientOpId: { in: d.data.photoOpIds } },
        data: { incidentId: incident.id },
      });
    await logAudit(
      {
        actor: { id: userId },
        action: "CREATE",
        entity: "Incident",
        entityId: incident.id,
        after: { kind, jobId, ticketId: ticket.id },
      },
      tx,
    );
    return { incident, ticket };
  });
  await notifyStaff({
    permission: "support.edit",
    title: `${label} reported: J-${a.job.number}`,
    body: `${firstName(a.staff)}: ${description.slice(0, 160)}`,
    entity: { type: "Ticket", id: ticket.id },
  });
  return { ok: true, incidentId: incident.id, ticketNumber: ticket.number };
}

// ── Masked contact ──
const contactSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("call") }),
  z.object({ mode: z.literal("sms"), body: z.string().trim().min(1).max(320) }),
]);

/** Dev without Twilio: record the relay in .outbox/ instead of placing it. */
async function devOutbox(name: string, data: object) {
  await mkdir(OUTBOX_DIR, { recursive: true });
  await writeFile(
    path.join(OUTBOX_DIR, `${name}-${Date.now()}.json`),
    JSON.stringify(data, null, 2),
  );
}

/**
 * Call: Twilio rings the cleaner's phone from the business number, then bridges to the client
 * with the business number as caller ID. SMS: sent to the client from the business number.
 */
export async function contactClient(
  userId: string,
  jobId: string,
  raw: unknown,
  ctx: Ctx = {},
): Promise<StaffResult<{ message: string }>> {
  const a = await crewAssignment(userId, jobId);
  if (!a) return { ok: false, error: "This visit isn't on your schedule." };
  if (torontoYmd(a.job.windowStart) !== torontoYmd(new Date()))
    return { ok: false, error: "You can contact the client on the day of the visit." };
  const d = contactSchema.safeParse(raw);
  if (!d.success) return { ok: false, error: "Write a message first." };
  const contact = await db.contact.findFirst({
    where: { clientId: a.job.clientId, deletedAt: null, phone: { not: null } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { phone: true },
  });
  const clientPhone = contact?.phone ? toE164(contact.phone) : null;
  if (!clientPhone)
    return {
      ok: false,
      error: "No phone number on file for this client. Message the office instead.",
    };
  await logAudit({
    actor: { id: userId },
    action: "CREATE",
    entity: "ClientContactRelay",
    entityId: jobId,
    after: { mode: d.data.mode },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });

  if (d.data.mode === "sms") {
    await sendSms({
      to: clientPhone,
      tag: "staff-relay",
      body: `Brightnest (${firstName(a.staff)}, your cleaner): ${d.data.body}`,
    });
    return { ok: true, message: "Message sent from the Brightnest number." };
  }
  const staffPhone = a.staff.phone ? toE164(a.staff.phone) : null;
  if (!staffPhone)
    return { ok: false, error: "Add your phone number in your profile to place calls." };
  const twiml = `<Response><Say>Connecting you to your Brightnest client.</Say><Dial callerId="${env.TWILIO_FROM_NUMBER ?? ""}" timeLimit="900">${clientPhone}</Dial></Response>`;
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Calls.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: staffPhone, From: env.TWILIO_FROM_NUMBER, Twiml: twiml }),
      },
    );
    if (!res.ok)
      return { ok: false, error: "The call couldn't be placed. Try again or message the office." };
    return { ok: true, message: "Your phone will ring — answer to be connected." };
  }
  if (env.NODE_ENV === "production")
    return { ok: false, error: "Calling isn't set up yet. Message the office." };
  await devOutbox("call", { to: staffPhone, bridgeTo: clientPhone, twiml });
  return { ok: true, message: "Your phone will ring — answer to be connected." };
}
