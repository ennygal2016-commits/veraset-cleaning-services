/**
 * Inbound channels into the inbox. Each message is stored once (TicketMessage.externalId = Twilio
 * MessageSid / email Message-ID / chat op id), matched to a client by phone or email, and appended to
 * that sender's open conversation or opens a new ticket.
 *  - SMS: STOP / START / HELP are CASL keywords: opt-out recorded (SmsOptOut + ConsentRecord, contacts'
 *    notifySms off), never turned into tickets. MMS photos are downloaded with Twilio credentials.
 *  - Email (Postmark inbound): "[T-123]" in the subject threads a reply when the sender matches.
 */
import "server-only";

import { randomUUID } from "node:crypto";

import type { TicketChannel } from "@prisma/client";

import { env } from "@/env";
import { smsKeyword, stripQuotedReply, ticketNumberFromSubject, ticketRef } from "@/lib/support";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { toE164 } from "@/server/integrations/sms";
import { putPrivateObject } from "@/server/integrations/storage";
import { checkUpload } from "@/server/integrations/uploads";
import { logAudit } from "@/server/services/audit";

import { addClientMessage, clientByEmail, clientByPhone, openTicket } from "./tickets";

type Attachment = { key: string; name: string; size: number; contentType: string };
const REOPEN_DAYS = 7;

/** The sender's conversation to continue: open, or resolved in the last week, newest activity first. */
async function conversationFor(
  where: { phone?: string; email?: string; clientId?: string | null },
  channel: TicketChannel,
  now: Date,
) {
  const or = [
    ...(where.phone ? [{ contactPhone: where.phone }] : []),
    ...(where.email ? [{ contactEmail: where.email }] : []),
    ...(where.clientId ? [{ clientId: where.clientId, channel }] : []),
  ];
  if (!or.length) return null;
  return db.ticket.findFirst({
    where: {
      deletedAt: null,
      OR: or,
      AND: [
        {
          OR: [
            { status: { in: ["OPEN", "PENDING", "IN_PROGRESS"] } },
            {
              status: "RESOLVED",
              resolvedAt: { gte: new Date(now.getTime() - REOPEN_DAYS * 86_400_000) },
            },
          ],
        },
      ],
    },
    orderBy: { lastMessageAt: "desc" },
    select: { id: true, number: true },
  });
}

async function storeAttachment(
  ticketId: string,
  name: string,
  bytes: Uint8Array,
  i: number,
): Promise<Attachment | null> {
  const check = checkUpload("photo", { size: bytes.length, bytes });
  if (!check.ok) return null;
  const key = `tickets/${ticketId}/${randomUUID()}-${i + 1}.${check.ext}`;
  await putPrivateObject(key, bytes, check.contentType);
  return { key, name: name.slice(0, 120), size: bytes.length, contentType: check.contentType };
}

// ── SMS ──────────────────────────────────────────────────────────────────────────────────────────
export type InboundSms = {
  from: string;
  to?: string;
  body: string;
  sid: string;
  media?: { url: string; contentType: string }[];
};
export type InboundSmsResult = {
  outcome: "ticket" | "message" | "duplicate" | "opted_out" | "opted_in" | "help" | "ignored";
  ticketId?: string;
  reply?: string;
};

async function recordSmsConsent(phone: string, action: "GRANTED" | "WITHDRAWN", keyword: string) {
  const last10 = phone.replace(/\D/g, "").slice(-10);
  const contacts = await db.$queryRaw<{ id: string; clientId: string; userId: string | null }[]>`
    SELECT "id", "clientId", "userId" FROM "Contact" WHERE "deletedAt" IS NULL AND right(regexp_replace(coalesce("phone", ''), '\\D', '', 'g'), 10) = ${last10}`;
  const who = {
    clientId: contacts[0]?.clientId ?? null,
    contactId: contacts[0]?.id ?? null,
    userId: contacts[0]?.userId ?? null,
    phone,
    source: "sms-keyword",
  };
  await db.$transaction(async (tx) => {
    if (action === "WITHDRAWN")
      await tx.smsOptOut.upsert({
        where: { phone },
        create: { phone, keyword, source: "twilio-inbound" },
        update: { keyword, optedOutAt: new Date() },
      });
    else await tx.smsOptOut.deleteMany({ where: { phone } });
    await tx.contact.updateMany({
      where: { id: { in: contacts.map((c) => c.id) } },
      data: { notifySms: action === "GRANTED" },
    });
    await tx.consentRecord.create({
      data: {
        ...who,
        type: "TRANSACTIONAL_SMS",
        action,
        wording: `Texted "${keyword}" to the business number`,
      },
    });
    // STOP also withdraws any marketing-text consent (CASL); START only restores service texts.
    if (action === "WITHDRAWN")
      await tx.consentRecord.create({
        data: {
          ...who,
          type: "MARKETING_SMS",
          action,
          wording: `Texted "${keyword}" to the business number`,
        },
      });
  });
  await logAudit({
    actor: "webhook",
    action: "UPDATE",
    entity: "SmsOptOut",
    entityId: null,
    after: { phone: `…${last10.slice(-4)}`, action, keyword, contacts: contacts.length },
  });
}

export async function inboundSms(m: InboundSms, now = new Date()): Promise<InboundSmsResult> {
  const from = toE164(m.from);
  if (!from || !m.sid) return { outcome: "ignored" };
  if (await db.ticketMessage.findUnique({ where: { externalId: m.sid }, select: { id: true } }))
    return { outcome: "duplicate" };
  const company = ((await db.setting.findUnique({ where: { key: "company.profile" } }))?.value ??
    {}) as { name?: string; phone?: string };
  const name = company.name ?? "Brightnest";
  const kw = smsKeyword(m.body);
  if (kw === "STOP") {
    await recordSmsConsent(from, "WITHDRAWN", m.body.trim().toUpperCase());
    return {
      outcome: "opted_out",
      reply: `${name}: you're unsubscribed and won't get more texts. Reply START to resubscribe.`,
    };
  }
  if (kw === "START") {
    await recordSmsConsent(from, "GRANTED", m.body.trim().toUpperCase());
    return {
      outcome: "opted_in",
      reply: `${name}: you're resubscribed to appointment texts. Reply STOP to opt out.`,
    };
  }
  if (kw === "HELP")
    return {
      outcome: "help",
      reply: `${name} cleaning: reply to this number to reach our office${company.phone ? ` or call ${company.phone}` : ""}. Reply STOP to opt out.`,
    };

  const match = await clientByPhone(from);
  const existing = await conversationFor({ phone: from, clientId: match?.clientId }, "SMS", now);
  const ticketId = existing?.id ?? randomUUID();
  const attachments: Attachment[] = [];
  const notes: string[] = [];
  for (const [i, media] of (m.media ?? []).slice(0, 5).entries()) {
    if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) {
      notes.push(`[${media.contentType} attachment not downloaded: Twilio isn't configured]`);
      continue;
    }
    try {
      const res = await fetch(media.url, {
        headers: {
          Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
        },
        signal: AbortSignal.timeout(15_000),
      });
      const a = res.ok
        ? await storeAttachment(
            ticketId,
            `mms-${i + 1}`,
            new Uint8Array(await res.arrayBuffer()),
            i,
          )
        : null;
      if (a) attachments.push(a);
      else notes.push(`[${media.contentType} attachment skipped]`);
    } catch {
      notes.push(`[${media.contentType} attachment couldn't be downloaded]`);
    }
  }
  const body = [m.body.trim(), ...notes].filter(Boolean).join("\n") || "(empty message)";
  if (existing) {
    await addClientMessage(existing.id, {
      body,
      channel: "SMS",
      externalId: m.sid,
      attachments,
      now,
    });
    return { outcome: "message", ticketId: existing.id };
  }
  const t = await openTicket({
    id: ticketId,
    channel: "SMS",
    subject: `SMS from ${match?.name ?? from}: ${m.body.trim().slice(0, 60) || "(photo)"}`,
    body,
    authorType: "CLIENT",
    clientId: match?.clientId ?? null,
    contactName: match?.name ?? null,
    contactPhone: from,
    externalId: m.sid,
    attachments,
    now,
  });
  return { outcome: "ticket", ticketId: t.id };
}

// ── Email (Postmark inbound JSON) ───────────────────────────────────────────────────────────────
export type PostmarkInbound = {
  FromFull?: { Email?: string; Name?: string };
  From?: string;
  Subject?: string;
  TextBody?: string;
  StrippedTextReply?: string;
  MessageID?: string;
  Headers?: { Name: string; Value: string }[];
  Attachments?: { Name: string; Content: string; ContentType: string; ContentLength: number }[];
};

export async function inboundEmail(
  p: PostmarkInbound,
  now = new Date(),
): Promise<{ outcome: "ticket" | "message" | "duplicate" | "ignored"; ticketId?: string }> {
  const email = (p.FromFull?.Email ?? p.From ?? "").trim().toLowerCase();
  const messageId = (p.MessageID ?? "").slice(0, 200);
  if (!email.includes("@") || !messageId) return { outcome: "ignored" };
  const header = (n: string) =>
    p.Headers?.find((h) => h.Name.toLowerCase() === n.toLowerCase())?.Value ?? "";
  // Loop protection: our own mail, auto-replies and bounces never become tickets.
  const ours = [env.SUPPORT_EMAIL, env.EMAIL_FROM].some(
    (a) => Boolean(a) && a!.toLowerCase().includes(email),
  );
  if (
    ours ||
    /^auto-(replied|generated)/i.test(header("Auto-Submitted")) ||
    /^(mailer-daemon|postmaster|no-?reply)@/i.test(email)
  )
    return { outcome: "ignored" };
  if (await db.ticketMessage.findUnique({ where: { externalId: messageId }, select: { id: true } }))
    return { outcome: "duplicate" };

  const match = await clientByEmail(email);
  const number = ticketNumberFromSubject(p.Subject);
  const threaded = number
    ? await db.ticket.findFirst({
        where: {
          number,
          deletedAt: null,
          status: { not: "CLOSED" },
          OR: [{ contactEmail: email }, ...(match ? [{ clientId: match.clientId }] : [])],
        },
        select: { id: true },
      })
    : await conversationFor({ email, clientId: null }, "EMAIL", now);
  const ticketId = threaded?.id ?? randomUUID();
  const attachments: Attachment[] = [];
  for (const [i, a] of (p.Attachments ?? []).slice(0, 5).entries()) {
    if (a.ContentLength > 8 * 1024 * 1024) continue;
    const stored = await storeAttachment(
      ticketId,
      a.Name,
      new Uint8Array(Buffer.from(a.Content, "base64")),
      i,
    );
    if (stored) attachments.push(stored);
  }
  const body =
    (p.StrippedTextReply?.trim() || stripQuotedReply(p.TextBody ?? "")).slice(0, 10_000) ||
    "(no text)";
  if (threaded) {
    await addClientMessage(threaded.id, {
      body,
      channel: "EMAIL",
      externalId: messageId,
      attachments,
      now,
    });
    return { outcome: "message", ticketId: threaded.id };
  }
  const subject =
    (p.Subject ?? "").replace(/^\s*((re|fwd?|tr)\s*:\s*)+/i, "").trim() || "Email to support";
  const t = await openTicket({
    id: ticketId,
    channel: "EMAIL",
    subject,
    body,
    authorType: "CLIENT",
    clientId: match?.clientId ?? null,
    contactName: p.FromFull?.Name || match?.name || null,
    contactEmail: email,
    externalId: messageId,
    attachments,
    now,
  });
  await sendEmail({
    to: email,
    replyTo: env.SUPPORT_EMAIL,
    subject: `Re: ${ticketRef(t.number)} ${subject}`,
    tag: "support-ack",
    text: `Thanks — we got your message and will reply soon (ticket ${ticketRef(t.number)}). Reply to this email to add anything.`,
    html: `<p>Thanks — we got your message and will reply soon (ticket ${ticketRef(t.number)}).</p><p>Reply to this email to add anything.</p>`,
  }).catch(() => null);
  return { outcome: "ticket", ticketId: t.id };
}
