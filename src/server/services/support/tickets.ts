/**
 * Ticket writes shared by every channel and the inbox: open a ticket (SLA from policy), add messages
 * (status rules: a client message re-opens; the office's first public reply stamps firstResponseAt and
 * moves it to "waiting on client"), and office actions — reply by email / SMS / portal, internal
 * notes, assign, change status / priority / type, resolve, log a call, book a re-clean, offer credit.
 */
import "server-only";

import type {
  MessageAuthorType,
  Prisma,
  TicketChannel,
  TicketPriority,
  TicketStatus,
  TicketType,
} from "@prisma/client";
import { z } from "zod";

import { env } from "@/env";
import { ticketRef, TICKET_PRIORITIES, TICKET_TYPES, type PriorityValue } from "@/lib/support";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { sendSms, toE164 } from "@/server/integrations/sms";
import { logAudit } from "@/server/services/audit";
import { issueCreditNote } from "@/server/services/billing/adjustments";
import { createReclean } from "@/server/services/jobs/detail";
import { notifyNewTicket } from "@/server/services/notify/office-events";

import { slaDueFor } from "./policy";

type Actor = Pick<AuthUser, "id" | "permissions"> & { name?: string | null };
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type SupportResult =
  { ok: true; message?: string; ticketId?: string } | { ok: false; error: string };
type Attachment = { key: string; name: string; size: number; contentType: string };
const OPENISH: TicketStatus[] = ["OPEN", "PENDING", "IN_PROGRESS"];
const esc = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const isId = (v: string) => z.uuid().safeParse(v).success;
const DENIED: SupportResult = { ok: false, error: "You don't have permission to work on tickets." };

/** Client matched by phone (last 10 digits of any contact or the client record). */
export async function clientByPhone(e164: string) {
  const last10 = e164.replace(/\D/g, "").slice(-10);
  if (last10.length !== 10) return null;
  const rows = await db.$queryRaw<
    { clientId: string; contactId: string | null; name: string | null }[]
  >`
    SELECT c."clientId", c."id" AS "contactId", c."firstName" AS "name" FROM "Contact" c JOIN "Client" k ON k."id" = c."clientId"
      WHERE c."deletedAt" IS NULL AND k."deletedAt" IS NULL AND right(regexp_replace(coalesce(c."phone", ''), '\\D', '', 'g'), 10) = ${last10}
    UNION ALL
    SELECT k."id", NULL, k."displayName" FROM "Client" k WHERE k."deletedAt" IS NULL AND right(regexp_replace(coalesce(k."phone", ''), '\\D', '', 'g'), 10) = ${last10}
    LIMIT 1`;
  return rows[0] ?? null;
}

export async function clientByEmail(email: string) {
  const e = email.trim().toLowerCase();
  const contact = await db.contact.findFirst({
    where: {
      deletedAt: null,
      email: { equals: e, mode: "insensitive" },
      client: { deletedAt: null },
    },
    select: { clientId: true, id: true, firstName: true },
  });
  if (contact)
    return { clientId: contact.clientId, contactId: contact.id, name: contact.firstName };
  const client = await db.client.findFirst({
    where: { deletedAt: null, email: { equals: e, mode: "insensitive" } },
    select: { id: true, displayName: true },
  });
  return client ? { clientId: client.id, contactId: null, name: client.displayName } : null;
}

export type OpenTicketInput = {
  /** Pre-generated id (attachments are stored under tickets/{id}/ before the row exists) */
  id?: string;
  channel: TicketChannel;
  type?: TicketType;
  priority?: TicketPriority;
  subject: string;
  body: string;
  authorType: MessageAuthorType;
  authorId?: string | null;
  clientId?: string | null;
  jobId?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  externalId?: string | null;
  attachments?: Attachment[];
  chatTokenHash?: string | null;
  createdById?: string | null;
  isInternal?: boolean;
  now?: Date;
};

export async function openTicket(i: OpenTicketInput) {
  const now = i.now ?? new Date();
  const type = i.type ?? "GENERAL";
  const priority = i.priority ?? "NORMAL";
  const ticket = await db.ticket.create({
    data: {
      ...(i.id ? { id: i.id } : {}),
      type,
      priority,
      channel: i.channel,
      subject: i.subject.slice(0, 160),
      clientId: i.clientId ?? null,
      jobId: i.jobId ?? null,
      contactName: i.contactName?.slice(0, 120) ?? null,
      contactEmail: i.contactEmail?.toLowerCase().slice(0, 200) ?? null,
      contactPhone: i.contactPhone ?? null,
      chatTokenHash: i.chatTokenHash ?? null,
      slaDueAt: await slaDueFor(type, priority as PriorityValue, now),
      lastMessageAt: now,
      createdById: i.createdById ?? null,
      messages: {
        create: {
          authorType: i.authorType,
          authorId: i.authorId ?? null,
          body: i.body.slice(0, 10_000),
          channel: i.channel,
          externalId: i.externalId ?? null,
          isInternal: Boolean(i.isInternal),
          attachments: i.attachments?.length
            ? (i.attachments as unknown as Prisma.InputJsonValue)
            : undefined,
          createdAt: now,
        },
      },
    },
  });
  await logAudit({
    actor: i.createdById ? { id: i.createdById } : "system",
    action: "CREATE",
    entity: "Ticket",
    entityId: ticket.id,
    after: { channel: i.channel, type, priority, clientId: i.clientId ?? null },
  });
  if (i.authorType === "CLIENT" || i.channel === "PHONE") await notifyNewTicket(ticket.id);
  return ticket;
}

/** Inbound client message on an existing ticket: re-opens resolved/waiting tickets. */
export async function addClientMessage(
  ticketId: string,
  m: {
    body: string;
    channel: TicketChannel;
    authorId?: string | null;
    externalId?: string | null;
    attachments?: Attachment[];
    now?: Date;
  },
) {
  const now = m.now ?? new Date();
  const t = await db.ticket.findUniqueOrThrow({
    where: { id: ticketId },
    select: { status: true, number: true, subject: true, assigneeId: true },
  });
  await db.$transaction([
    db.ticketMessage.create({
      data: {
        ticketId,
        authorType: "CLIENT",
        authorId: m.authorId ?? null,
        body: m.body.slice(0, 10_000),
        channel: m.channel,
        externalId: m.externalId ?? null,
        attachments: m.attachments?.length
          ? (m.attachments as unknown as Prisma.InputJsonValue)
          : undefined,
        createdAt: now,
      },
    }),
    db.ticket.update({
      where: { id: ticketId },
      data: {
        lastMessageAt: now,
        ...(["PENDING", "RESOLVED"].includes(t.status) ? { status: "OPEN", resolvedAt: null } : {}),
      },
    }),
  ]);
  if (t.assigneeId) {
    const { notifyUser } = await import("@/server/services/notifications");
    await notifyUser(t.assigneeId, {
      title: `Reply on T-${t.number}`,
      body: m.body.slice(0, 140),
      entity: { type: "Ticket", id: ticketId },
    });
  }
}

/** Where a public reply goes for this ticket. */
async function recipient(ticketId: string) {
  const t = await db.ticket.findUniqueOrThrow({
    where: { id: ticketId },
    select: {
      id: true,
      number: true,
      subject: true,
      channel: true,
      status: true,
      firstResponseAt: true,
      contactEmail: true,
      contactPhone: true,
      contactName: true,
      chatTokenHash: true,
      client: {
        select: {
          email: true,
          phone: true,
          displayName: true,
          contacts: {
            where: { deletedAt: null, isPrimary: true },
            select: { email: true, phone: true, firstName: true, notifySms: true },
            take: 1,
          },
        },
      },
    },
  });
  const primary = t.client?.contacts[0];
  return {
    t,
    email: t.contactEmail ?? primary?.email ?? t.client?.email ?? null,
    phone: toE164(t.contactPhone ?? primary?.phone ?? t.client?.phone ?? "") ?? null,
    name: t.contactName ?? primary?.firstName ?? t.client?.displayName ?? "there",
    smsAllowed: primary ? primary.notifySms : true,
  };
}

export const replySchema = z.object({
  ticketId: z.uuid(),
  mode: z.enum(["reply", "note", "sms"]),
  body: z.string().trim().min(1, "Write a message").max(5000),
});

/** Composer: public reply (email, plus portal/chat thread), internal note, or SMS from the business number. */
export async function replyToTicket(
  user: Actor,
  raw: z.input<typeof replySchema>,
  ctx: Ctx = {},
): Promise<SupportResult> {
  if (!can(user, "support.edit")) return DENIED;
  const p = replySchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Write a message." };
  const { ticketId, mode, body } = p.data;
  const now = ctx.now ?? new Date();
  const r = await recipient(ticketId).catch(() => null);
  if (!r) return { ok: false, error: "Ticket not found." };
  let channel: TicketChannel | null = null;
  let externalId: string | null = null;
  let toAddress: string | null = null;
  if (mode === "sms") {
    if (!r.phone) return { ok: false, error: "There's no mobile number for this ticket." };
    try {
      const sent = await sendSms({ to: r.phone, body, tag: `ticket-${r.t.number}` });
      if (sent.status === "suppressed")
        return {
          ok: false,
          error: "This number texted STOP, so it can't receive messages until they text START.",
        };
      externalId = sent.sid;
    } catch (err) {
      return { ok: false, error: `The text couldn't be sent: ${(err as Error).message}` };
    }
    channel = "SMS";
    toAddress = r.phone;
  } else if (mode === "reply") {
    channel =
      r.t.channel === "CHAT"
        ? "CHAT"
        : r.email
          ? "EMAIL"
          : r.t.channel === "PORTAL"
            ? "PORTAL"
            : null;
    if (!channel)
      return {
        ok: false,
        error: "No email address on this ticket. Reply by SMS or log a call instead.",
      };
    if (r.email && channel !== "CHAT") {
      const link = `${env.NEXT_PUBLIC_APP_URL}/account/support/${r.t.id}`;
      await sendEmail({
        to: r.email,
        replyTo: env.SUPPORT_EMAIL,
        subject: `Re: ${ticketRef(r.t.number)} ${r.t.subject}`,
        tag: "support-reply",
        text: `${body}\n\n—\n${user.name ?? "Brightnest support"}\nReply to this email or see the conversation: ${link}`,
        html: `<p>${esc(body).replace(/\n/g, "<br>")}</p><p style="color:#5B6E7A">— ${esc(user.name ?? "Brightnest support")}<br>Reply to this email or <a href="${link}">see the conversation</a>.</p>`,
      });
      toAddress = r.email;
    }
  }
  await db.$transaction([
    db.ticketMessage.create({
      data: {
        ticketId,
        authorType: "OFFICE",
        authorId: user.id,
        body,
        isInternal: mode === "note",
        channel,
        externalId,
        toAddress,
        deliveryStatus: channel === "SMS" || channel === "EMAIL" ? "sent" : null,
        createdAt: now,
      },
    }),
    db.ticket.update({
      where: { id: ticketId },
      data:
        mode === "note"
          ? { lastMessageAt: now }
          : {
              lastMessageAt: now,
              firstResponseAt: r.t.firstResponseAt ?? now,
              status: ["OPEN", "IN_PROGRESS"].includes(r.t.status) ? "PENDING" : r.t.status,
            },
    }),
  ]);
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Ticket",
    entityId: ticketId,
    after: { message: mode, channel },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return {
    ok: true,
    message:
      mode === "note"
        ? "Note added"
        : mode === "sms"
          ? "Text sent"
          : channel === "EMAIL"
            ? "Reply emailed"
            : "Reply posted",
  };
}

export const updateSchema = z.object({
  ticketId: z.uuid(),
  status: z.enum(["OPEN", "PENDING", "IN_PROGRESS", "RESOLVED", "CLOSED"]).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  type: z.enum(TICKET_TYPES).optional(),
  assigneeId: z.union([z.uuid(), z.literal("")]).optional(),
  clientId: z.uuid().optional(),
  jobId: z.union([z.uuid(), z.literal("")]).optional(),
});

/** Status / priority / type / assignee / links. Priority or type changes recompute the SLA from creation time. */
export async function updateTicket(
  user: Actor,
  raw: z.input<typeof updateSchema>,
  ctx: Ctx = {},
): Promise<SupportResult> {
  if (!can(user, "support.edit")) return DENIED;
  const p = updateSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the ticket." };
  const d = p.data;
  const now = ctx.now ?? new Date();
  const t = await db.ticket.findFirst({ where: { id: d.ticketId, deletedAt: null } });
  if (!t) return { ok: false, error: "Ticket not found." };
  const data: Prisma.TicketUncheckedUpdateInput = {};
  if (d.status && d.status !== t.status)
    Object.assign(data, {
      status: d.status,
      resolvedAt:
        d.status === "RESOLVED" ? now : d.status === "CLOSED" ? (t.resolvedAt ?? now) : null,
      closedAt: d.status === "CLOSED" ? now : null,
    });
  if (d.assigneeId !== undefined) {
    if (
      d.assigneeId &&
      !(await db.user.findFirst({
        where: {
          id: d.assigneeId,
          status: "ACTIVE",
          roles: {
            some: { role: { permissions: { some: { permission: { key: "support.edit" } } } } },
          },
        },
      }))
    )
      return { ok: false, error: "Choose someone on the support team." };
    data.assigneeId = d.assigneeId || null;
  }
  if (d.clientId) data.clientId = d.clientId;
  if (d.jobId !== undefined) {
    if (
      d.jobId &&
      !(await db.job.findFirst({
        where: { id: d.jobId, clientId: d.clientId ?? t.clientId ?? undefined },
      }))
    )
      return { ok: false, error: "That visit isn't this client's." };
    data.jobId = d.jobId || null;
  }
  const priority = d.priority ?? t.priority;
  const type = d.type ?? t.type;
  if (priority !== t.priority || type !== t.type)
    Object.assign(data, {
      priority,
      type,
      slaDueAt: await slaDueFor(type, priority as PriorityValue, t.createdAt),
    });
  if (!Object.keys(data).length) return { ok: true };
  await db.ticket.update({ where: { id: t.id }, data });
  const changed = Object.keys(data).filter(
    (k) => !["resolvedAt", "closedAt", "slaDueAt"].includes(k),
  );
  await db.ticketMessage.create({
    data: {
      ticketId: t.id,
      authorType: "SYSTEM",
      authorId: user.id,
      isInternal: true,
      body: `${user.name ?? "Office"} changed ${changed.map((k) => `${k} → ${String((data as Record<string, unknown>)[k] ?? "none").toLowerCase()}`).join(", ")}`,
    },
  });
  if (d.assigneeId && d.assigneeId !== user.id) {
    const { notifyUser } = await import("@/server/services/notifications");
    await notifyUser(d.assigneeId, {
      title: `Ticket T-${t.number} assigned to you`,
      body: t.subject,
      entity: { type: "Ticket", id: t.id },
    });
  }
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Ticket",
    entityId: t.id,
    before: { status: t.status, priority: t.priority, type: t.type, assigneeId: t.assigneeId },
    after: data as Record<string, unknown>,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, message: d.status === "RESOLVED" ? "Ticket resolved" : "Ticket updated" };
}

/** One click from the inbox: a linked, non-billable re-clean of the ticket's visit (claim-window rules apply). */
export async function bookRecleanFromTicket(
  user: Actor,
  ticketId: string,
  input: { date: string; overrideReason?: string },
  ctx: Ctx = {},
): Promise<SupportResult & { jobId?: string; fieldErrors?: Record<string, string> }> {
  if (!can(user, "support.edit") || !can(user, "jobs.edit"))
    return { ok: false, error: "You need support and jobs access to book a re-clean." };
  if (!isId(ticketId)) return { ok: false, error: "Ticket not found." };
  const t = await db.ticket.findFirst({
    where: { id: ticketId, deletedAt: null },
    select: { id: true, jobId: true, status: true },
  });
  if (!t) return { ok: false, error: "Ticket not found." };
  if (!t.jobId) return { ok: false, error: "Link the ticket to the visit first." };
  const r = await createReclean(
    user,
    { originalJobId: t.jobId, ticketId, date: input.date, overrideReason: input.overrideReason },
    ctx,
  );
  if (!r.ok)
    return {
      ok: false,
      error: r.error,
      fieldErrors: "fieldErrors" in r ? (r.fieldErrors as Record<string, string>) : undefined,
    };
  const job = await db.job.findUniqueOrThrow({
    where: { id: r.jobId },
    select: { number: true, windowStart: true },
  });
  const when = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(job.windowStart);
  await db.ticketMessage.create({
    data: {
      ticketId,
      authorType: "SYSTEM",
      authorId: user.id,
      isInternal: true,
      body: `Re-clean J-${job.number} booked for ${when} (non-billable). Assign a team on the schedule.`,
    },
  });
  await db.ticket.update({
    where: { id: ticketId },
    data: {
      status: OPENISH.includes(t.status) ? "IN_PROGRESS" : t.status,
      lastMessageAt: new Date(),
    },
  });
  return { ok: true, jobId: r.jobId, message: `Re-clean J-${job.number} booked for ${when}` };
}

/** Goodwill credit on the client's account (credit note), noted on the ticket. */
export async function offerCredit(
  user: Actor,
  ticketId: string,
  amountCents: number,
  reason: string,
  ctx: Ctx = {},
): Promise<SupportResult> {
  if (!can(user, "support.edit") || !can(user, "invoices.refund"))
    return { ok: false, error: "You need refund permission to offer a credit." };
  const t = isId(ticketId)
    ? await db.ticket.findFirst({
        where: { id: ticketId, deletedAt: null },
        select: { id: true, number: true, clientId: true },
      })
    : null;
  if (!t?.clientId) return { ok: false, error: "Link the ticket to a client first." };
  const r = await issueCreditNote(
    user,
    { clientId: t.clientId, amountCents, reason: `T-${t.number}: ${reason}`, target: "account" },
    ctx,
  );
  if (!r.ok) return r;
  await db.ticketMessage.create({
    data: {
      ticketId,
      authorType: "SYSTEM",
      authorId: user.id,
      isInternal: true,
      body: `Account credit of $${(amountCents / 100).toFixed(2)} issued (${reason}). It's used automatically on the next invoice.`,
    },
  });
  return { ok: true, message: "Credit added to the client's account" };
}

export const callSchema = z.object({
  ticketId: z.union([z.uuid(), z.literal("")]).optional(),
  clientId: z.union([z.uuid(), z.literal("")]).optional(),
  phone: z.string().trim().max(30).optional(),
  name: z.string().trim().max(120).optional(),
  subject: z.string().trim().max(160).optional(),
  type: z.enum(TICKET_TYPES).default("GENERAL"),
  notes: z.string().trim().min(3, "Write what was said").max(5000),
});

/** Phone call log: on an existing ticket, or a new PHONE ticket. */
export async function logCall(
  user: Actor,
  raw: z.input<typeof callSchema>,
  ctx: Ctx = {},
): Promise<SupportResult> {
  if (!can(user, "support.edit")) return DENIED;
  const p = callSchema.safeParse(raw);
  if (!p.success)
    return { ok: false, error: p.error.issues[0]?.message ?? "Check the call details." };
  const d = p.data;
  const now = ctx.now ?? new Date();
  const phone = d.phone ? toE164(d.phone) : null;
  if (d.ticketId) {
    const t = await db.ticket.findFirst({
      where: { id: d.ticketId, deletedAt: null },
      select: { id: true, firstResponseAt: true },
    });
    if (!t) return { ok: false, error: "Ticket not found." };
    await db.ticketMessage.create({
      data: {
        ticketId: t.id,
        authorType: "OFFICE",
        authorId: user.id,
        channel: "PHONE",
        isInternal: false,
        body: `Phone call: ${d.notes}`,
        createdAt: now,
      },
    });
    await db.ticket.update({
      where: { id: t.id },
      data: { lastMessageAt: now, firstResponseAt: t.firstResponseAt ?? now },
    });
    await logAudit({
      actor: { id: user.id },
      action: "UPDATE",
      entity: "Ticket",
      entityId: t.id,
      after: { call: true },
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true, message: "Call logged", ticketId: t.id };
  }
  const match = d.clientId ? { clientId: d.clientId } : phone ? await clientByPhone(phone) : null;
  const t = await openTicket({
    channel: "PHONE",
    type: d.type,
    subject: d.subject || `Call from ${d.name || phone || "client"}`,
    body: d.notes,
    authorType: "OFFICE",
    authorId: user.id,
    clientId: match?.clientId ?? null,
    contactName: d.name || null,
    contactPhone: phone,
    createdById: user.id,
    now,
  });
  await db.ticket.update({
    where: { id: t.id },
    data: { firstResponseAt: now, assigneeId: user.id },
  });
  return { ok: true, message: `Call logged as T-${t.number}`, ticketId: t.id };
}

/** The client's open SMS conversation, or a new one (office-started, no inbound message yet). */
export async function smsConversationFor(
  user: Actor,
  clientId: string,
): Promise<{ ok: true; ticketId: string } | { ok: false; error: string }> {
  const client = await db.client.findFirst({
    where: { id: clientId, deletedAt: null },
    select: {
      id: true,
      displayName: true,
      phone: true,
      contacts: {
        where: { deletedAt: null, isPrimary: true },
        take: 1,
        select: { phone: true, notifySms: true },
      },
    },
  });
  if (!client) return { ok: false, error: "Client not found." };
  const phone = toE164(client.contacts[0]?.phone ?? client.phone ?? "");
  if (!phone) return { ok: false, error: "This client has no mobile number." };
  if (client.contacts[0] && !client.contacts[0].notifySms)
    return { ok: false, error: "The primary contact has opted out of text messages." };
  const open = await db.ticket.findFirst({
    where: {
      deletedAt: null,
      status: { in: OPENISH },
      OR: [{ clientId, channel: "SMS" }, { contactPhone: phone }],
    },
    orderBy: { lastMessageAt: "desc" },
    select: { id: true },
  });
  if (open) return { ok: true, ticketId: open.id };
  const t = await openTicket({
    channel: "SMS",
    subject: `SMS conversation with ${client.displayName}`,
    body: `${user.name ?? "The office"} started a text conversation from the client profile.`,
    authorType: "SYSTEM",
    authorId: user.id,
    isInternal: true,
    clientId,
    contactPhone: phone,
    createdById: user.id,
  });
  await db.ticket.update({ where: { id: t.id }, data: { assigneeId: user.id } });
  return { ok: true, ticketId: t.id };
}
