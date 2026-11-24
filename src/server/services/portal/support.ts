/** Portal support tickets: create (with photos), list, view the thread (never internal notes), reply. */
import "server-only";

import { randomUUID } from "node:crypto";

import type { Prisma, TicketPriority, TicketType } from "@prisma/client";
import { z } from "zod";

import { db } from "@/server/db";
import { putPrivateObject, signedReadUrl } from "@/server/integrations/storage";
import { checkUpload } from "@/server/integrations/uploads";
import { logAudit } from "@/server/services/audit";
import { notifyOffice, type FileInput } from "@/server/services/leads";
import { notifyNewTicket } from "@/server/services/notify/office-events";
import { slaDueFor } from "@/server/services/support/policy";

import { isUuid } from "./bookings";
import { jobWhere, ticketWhere, type PortalScope } from "./scope-where";

export const PORTAL_TICKET_TYPES = [
  ["COMPLAINT", "Complaint"],
  ["RECLEAN", "Re-clean request"],
  ["DAMAGE", "Damage claim"],
  ["BILLING", "Billing question"],
  ["LOST_AND_FOUND", "Lost item"],
] as const satisfies readonly (readonly [TicketType, string])[];

const PRIORITY: Partial<Record<TicketType, TicketPriority>> = { DAMAGE: "HIGH", RECLEAN: "HIGH" };
export const MAX_TICKET_PHOTOS = 5;

export const ticketSchema = z.object({
  type: z.enum(PORTAL_TICKET_TYPES.map(([k]) => k) as [TicketType, ...TicketType[]]),
  subject: z.string().trim().min(3, "Add a short subject").max(120),
  body: z.string().trim().min(5, "Tell us what happened").max(5000),
  jobId: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export const replySchema = z.object({
  body: z.string().trim().min(1, "Write a message").max(5000),
});

/** SLA due time from Settings "support.sla" (per type + priority; see support/policy.ts). */
export async function ticketSlaDue(
  priority: TicketPriority,
  from: Date,
  tx: Pick<typeof db, "setting"> = db,
  type: string = "GENERAL",
): Promise<Date> {
  return slaDueFor(type, priority, from, tx);
}

type Ctx = { ip?: string | null; userAgent?: string | null };
type Attachment = { key: string; name: string; size: number; contentType: string };

async function storePhotos(
  ticketId: string,
  files: FileInput[],
): Promise<{ ok: true; attachments: Attachment[] } | { ok: false; error: string }> {
  if (files.length > MAX_TICKET_PHOTOS)
    return { ok: false, error: `Up to ${MAX_TICKET_PHOTOS} photos per message.` };
  const out: Attachment[] = [];
  for (const [i, f] of files.entries()) {
    const check = checkUpload("photo", f);
    if (!check.ok) return { ok: false, error: `${f.name}: ${check.error}` };
    const key = `tickets/${ticketId}/${randomUUID()}-${i + 1}.${check.ext}`;
    await putPrivateObject(key, f.bytes, check.contentType);
    out.push({ key, name: f.name.slice(0, 120), size: f.size, contentType: check.contentType });
  }
  return { ok: true, attachments: out };
}

export async function createTicket(
  scope: PortalScope,
  raw: z.input<typeof ticketSchema>,
  files: FileInput[],
  ctx: Ctx = {},
) {
  const parsed = ticketSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false as const,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const d = parsed.data;
  const job =
    d.jobId && isUuid(d.jobId)
      ? await db.job.findFirst({
          where: jobWhere(scope, { id: d.jobId }),
          select: { id: true, number: true, propertyId: true },
        })
      : null;
  if (d.jobId && !job)
    return { ok: false as const, fieldErrors: { jobId: "Choose one of your cleans" } };
  const propertyId =
    job?.propertyId ?? (scope.restricted ? scope.propertyIds[0] : (scope.activePropertyId ?? null));
  const id = randomUUID();
  const stored = await storePhotos(id, files);
  if (!stored.ok) return { ok: false as const, fieldErrors: { photos: stored.error } };
  const priority = PRIORITY[d.type] ?? "NORMAL";
  const now = new Date();
  const ticket = await db.ticket.create({
    data: {
      id,
      type: d.type,
      priority,
      channel: "PORTAL",
      subject: d.subject,
      clientId: scope.clientId,
      propertyId,
      jobId: job?.id ?? null,
      slaDueAt: await ticketSlaDue(priority, now, db, d.type),
      lastMessageAt: now,
      createdById: scope.userId,
      messages: {
        create: {
          authorType: "CLIENT",
          authorId: scope.userId,
          channel: "PORTAL",
          body: d.body,
          attachments: stored.attachments.length
            ? (stored.attachments as unknown as Prisma.InputJsonValue)
            : undefined,
        },
      },
    },
  });
  await logAudit({
    actor: { id: scope.userId },
    action: "CREATE",
    entity: "Ticket",
    entityId: ticket.id,
    after: { type: d.type, priority, jobId: job?.id ?? null, photos: stored.attachments.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  await notifyNewTicket(ticket.id);
  return { ok: true as const, ticketId: ticket.id, number: ticket.number };
}

export async function listTickets(scope: PortalScope) {
  return db.ticket.findMany({
    where: ticketWhere(scope),
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      number: true,
      type: true,
      status: true,
      subject: true,
      createdAt: true,
      updatedAt: true,
      job: { select: { number: true } },
    },
    take: 100,
  });
}

export async function getTicket(scope: PortalScope, ticketId: string) {
  if (!isUuid(ticketId)) return null;
  const ticket = await db.ticket.findFirst({
    where: ticketWhere(scope, { id: ticketId }),
    include: {
      job: { select: { id: true, number: true } },
      messages: { where: { isInternal: false }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!ticket) return null;
  const messages = await Promise.all(
    ticket.messages.map(async (m) => ({
      id: m.id,
      authorType: m.authorType,
      mine: m.authorId === scope.userId,
      body: m.body,
      createdAt: m.createdAt,
      attachments: await Promise.all(
        ((m.attachments as Attachment[] | null) ?? []).map(async (a) => ({
          name: a.name,
          url: await signedReadUrl(a.key, 600),
        })),
      ),
    })),
  );
  return { ...ticket, messages };
}

export async function replyToTicket(
  scope: PortalScope,
  ticketId: string,
  raw: z.input<typeof replySchema>,
  files: FileInput[],
  ctx: Ctx = {},
) {
  const parsed = replySchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]!.message };
  const ticket = isUuid(ticketId)
    ? await db.ticket.findFirst({
        where: ticketWhere(scope, { id: ticketId }),
        select: { id: true, number: true, status: true, subject: true },
      })
    : null;
  if (!ticket) return { ok: false as const, error: "Ticket not found." };
  if (ticket.status === "CLOSED")
    return { ok: false as const, error: "This ticket is closed. Please open a new one." };
  const stored = await storePhotos(ticket.id, files);
  if (!stored.ok) return { ok: false as const, error: stored.error };
  await db.$transaction([
    db.ticketMessage.create({
      data: {
        ticketId: ticket.id,
        authorType: "CLIENT",
        authorId: scope.userId,
        channel: "PORTAL",
        body: parsed.data.body,
        attachments: stored.attachments.length
          ? (stored.attachments as unknown as Prisma.InputJsonValue)
          : undefined,
      },
    }),
    // A client reply re-opens a resolved ticket, or moves a "waiting on client" ticket back to the office.
    db.ticket.update({
      where: { id: ticket.id },
      data: {
        status:
          ticket.status === "RESOLVED" || ticket.status === "PENDING" ? "OPEN" : ticket.status,
        resolvedAt: ticket.status === "RESOLVED" ? null : undefined,
        lastMessageAt: new Date(),
      },
    }),
  ]);
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "Ticket",
    entityId: ticket.id,
    after: { reply: true, photos: stored.attachments.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  await notifyOffice(
    `Client replied on T-${ticket.number}: ${ticket.subject}`,
    [parsed.data.body],
    { permission: "support.view", entity: { type: "Ticket", id: ticket.id } },
  );
  return { ok: true as const };
}

/** Cleans the client can attach to a ticket (last 90 days). */
export async function recentJobsForTickets(scope: PortalScope) {
  return db.job.findMany({
    where: jobWhere(scope, {
      windowStart: { gte: new Date(Date.now() - 90 * 86_400_000) },
      status: { in: ["COMPLETED", "INVOICED", "PAID", "NO_ACCESS", "CONFIRMED", "SCHEDULED"] },
    }),
    orderBy: { windowStart: "desc" },
    select: { id: true, number: true, windowStart: true, service: { select: { name: true } } },
    take: 20,
  });
}
