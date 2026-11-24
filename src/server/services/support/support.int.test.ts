/**
 * Support inbox against the real database (Phase 15 "done when"): an inbound SMS through the Twilio
 * webhook route opens a ticket for the matching client; the office replies by SMS, books a linked
 * non-billable re-clean from the ticket and resolves it. Also: webhook replays are stored once,
 * STOP/START (CASL), email threading by [T-n], website chat, internal notes stay internal, SLA policy.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { POST as twilioWebhook } from "@/app/api/webhooks/twilio/sms/route";
import { ROLE_PERMISSIONS, type Permission } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { OUTBOX_DIR } from "@/server/integrations/email";
import { sendSms } from "@/server/integrations/sms";
import { addDaysYmd, torontoYmd } from "@/server/services/pricing-time";

import { pollChat, postChat, startChat } from "./chat";
import { inboundEmail } from "./inbound";
import { saveSlaPolicy } from "./policy";
import { bookRecleanFromTicket, openTicket, replyToTicket, updateTicket } from "./tickets";

const tag = `sup${Date.now()}`;
const digits = String(Date.now()).slice(-7);
const PHONE = `+1416${digits}`;
const EMAIL = `${tag}@example.com`;
let office: { id: string; permissions: Set<Permission>; name: string };
let clientId: string | undefined;
let jobId: string | undefined;
let slaBefore: unknown;
const ticketIds = new Set<string>();

async function sms(body: string, sid = `SM${tag}${Math.random().toString(36).slice(2, 10)}`) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({
    From: PHONE,
    To: "+16475550100",
    Body: body,
    MessageSid: sid,
    NumMedia: "0",
  }))
    fd.set(k, v);
  const res = await twilioWebhook(
    new Request("http://localhost/api/webhooks/twilio/sms", { method: "POST", body: fd }),
  );
  return { status: res.status, xml: await res.text(), sid };
}

async function smsOutbox(to: string) {
  const files = (await readdir(OUTBOX_DIR).catch(() => [] as string[])).filter((f) =>
    f.startsWith("sms-"),
  );
  const out: { to: string; body: string }[] = [];
  for (const f of files) out.push(JSON.parse(await readFile(path.join(OUTBOX_DIR, f), "utf8")));
  return out.filter((m) => m.to === to);
}

beforeAll(async () => {
  const u = await db.user.findFirstOrThrow({
    where: { roles: { some: { role: { key: "OWNER" } } } },
    select: { id: true, name: true },
  });
  office = {
    id: u.id,
    permissions: new Set<Permission>(ROLE_PERMISSIONS.OWNER),
    name: u.name ?? "Owner",
  };
  slaBefore = (await db.setting.findUnique({ where: { key: "support.sla" } }))?.value;
  const service = await db.service.findFirstOrThrow({
    where: { slug: "regular-cleaning" },
    select: { id: true },
  });
  const c = await db.client.create({
    data: {
      displayName: `Sup ${tag}`,
      email: EMAIL,
      contacts: {
        create: {
          firstName: "Robin",
          phone: `(416) ${digits.slice(0, 3)}-${digits.slice(3)}`,
          email: EMAIL,
          isPrimary: true,
        },
      },
      properties: {
        create: { line1: "9 Sup St", city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
      },
    },
    include: { properties: true },
  });
  clientId = c.id;
  const done = new Date(Date.now() - 2 * 3_600_000);
  jobId = (
    await db.job.create({
      data: {
        clientId: c.id,
        propertyId: c.properties[0]!.id,
        serviceId: service.id,
        status: "COMPLETED",
        completedAt: done,
        serviceDate: new Date(`${torontoYmd(done)}T00:00:00Z`),
        windowStart: new Date(done.getTime() - 3 * 3_600_000),
        windowEnd: new Date(done.getTime() - 3_600_000),
        estimatedMinutes: 180,
        subtotalCents: 20000,
        taxCents: 2600,
        totalCents: 22600,
        pricingSnapshot: { source: tag },
      },
    })
  ).id;
});

afterAll(async () => {
  if (clientId) {
    const tickets = await db.ticket.findMany({
      where: {
        OR: [
          { clientId },
          { id: { in: [...ticketIds] } },
          { contactEmail: { contains: tag } },
          { contactPhone: PHONE },
        ],
      },
      select: { id: true, recleanJobId: true },
    });
    const recleans = tickets.map((t) => t.recleanJobId).filter((x): x is string => Boolean(x));
    await db.ticket.deleteMany({ where: { id: { in: tickets.map((t) => t.id) } } });
    await db.job.deleteMany({ where: { id: { in: [...recleans, ...(jobId ? [jobId] : [])] } } });
    await db.consentRecord.deleteMany({ where: { phone: PHONE } });
    await db.smsOptOut.deleteMany({ where: { phone: PHONE } });
    await db.creditNote.deleteMany({ where: { clientId } });
    await db.property.deleteMany({ where: { clientId } });
    await db.contact.deleteMany({ where: { clientId } });
    await db.client.deleteMany({ where: { id: clientId } });
  }
  if (slaBefore !== undefined)
    await db.setting.update({
      where: { key: "support.sla" },
      data: { value: slaBefore as object },
    });
  await db.$disconnect();
});

describe("SMS → ticket → SMS reply → re-clean → resolved", () => {
  it("runs the whole flow", async () => {
    const first = await sms("Hi, the oven wasn't cleaned today and there's dust under the bed.");
    expect(first.status).toBe(200);
    expect(first.xml).toBe('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    const ticket = await db.ticket.findFirstOrThrow({
      where: { contactPhone: PHONE },
      include: { messages: true },
    });
    ticketIds.add(ticket.id);
    expect(ticket).toMatchObject({ channel: "SMS", status: "OPEN", clientId, type: "GENERAL" });
    expect(ticket.slaDueAt).not.toBeNull();
    expect(ticket.messages).toMatchObject([
      { authorType: "CLIENT", channel: "SMS", externalId: first.sid },
    ]);

    // Twilio retries the same MessageSid: stored once. A follow-up joins the same conversation.
    await sms("Hi, the oven wasn't cleaned today and there's dust under the bed.", first.sid);
    await sms("Photos coming by email.");
    expect(await db.ticketMessage.count({ where: { ticketId: ticket.id } })).toBe(2);
    expect(await db.ticket.count({ where: { contactPhone: PHONE } })).toBe(1);

    // Office replies by SMS from the business number.
    expect(
      await replyToTicket(office, {
        ticketId: ticket.id,
        mode: "sms",
        body: "Sorry about that, Robin. We'll come back to fix it.",
      }),
    ).toMatchObject({ ok: true, message: "Text sent" });
    expect((await smsOutbox(PHONE)).some((m) => m.body.startsWith("Sorry about that, Robin"))).toBe(
      true,
    );
    let t = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(t.status).toBe("PENDING");
    expect(t.firstResponseAt).not.toBeNull();
    // An internal note never goes out and doesn't change the status.
    expect(
      (
        await replyToTicket(office, {
          ticketId: ticket.id,
          mode: "note",
          body: "Check with Maria's team.",
        })
      ).ok,
    ).toBe(true);

    await sms("Tomorrow morning works.");
    expect((await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe("OPEN");

    // Book the re-clean: needs the visit linked first.
    const tomorrow = addDaysYmd(torontoYmd(new Date()), 1);
    expect(await bookRecleanFromTicket(office, ticket.id, { date: tomorrow })).toMatchObject({
      ok: false,
      error: expect.stringContaining("Link the ticket"),
    });
    expect((await updateTicket(office, { ticketId: ticket.id, jobId, type: "RECLEAN" })).ok).toBe(
      true,
    );
    const booked = await bookRecleanFromTicket(office, ticket.id, { date: tomorrow });
    expect(booked).toMatchObject({ ok: true, jobId: expect.any(String) });
    const reclean = await db.job.findUniqueOrThrow({ where: { id: booked.jobId! } });
    expect(reclean).toMatchObject({
      isReclean: true,
      billable: false,
      recleanOfId: jobId,
      totalCents: 0,
      status: "CONFIRMED",
    });
    t = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(t).toMatchObject({ recleanJobId: reclean.id, status: "IN_PROGRESS" });
    expect(await bookRecleanFromTicket(office, ticket.id, { date: tomorrow })).toMatchObject({
      ok: false,
      error: expect.stringContaining("already"),
    });

    expect(await updateTicket(office, { ticketId: ticket.id, status: "RESOLVED" })).toMatchObject({
      ok: true,
      message: "Ticket resolved",
    });
    t = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(t.status).toBe("RESOLVED");
    expect(t.resolvedAt).not.toBeNull();
  });
});

describe("CASL: STOP and START", () => {
  it("STOP opts the number out (recorded, confirmed, outbound suppressed); START opts back in", async () => {
    const stop = await sms("STOP");
    expect(stop.xml).toContain("unsubscribed");
    expect(await db.smsOptOut.findUnique({ where: { phone: PHONE } })).toMatchObject({
      keyword: "STOP",
    });
    expect(
      await db.consentRecord.count({
        where: {
          phone: PHONE,
          action: "WITHDRAWN",
          type: { in: ["TRANSACTIONAL_SMS", "MARKETING_SMS"] },
        },
      }),
    ).toBe(2);
    expect((await db.contact.findFirstOrThrow({ where: { clientId } })).notifySms).toBe(false);
    expect(await sendSms({ to: PHONE, body: "reminder" })).toEqual({
      status: "suppressed",
      sid: null,
    });
    const ticket = await db.ticket.findFirstOrThrow({ where: { contactPhone: PHONE } });
    expect(
      await replyToTicket(office, { ticketId: ticket.id, mode: "sms", body: "hello?" }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("STOP") });
    expect(
      await db.ticketMessage.count({ where: { ticket: { contactPhone: PHONE }, body: "STOP" } }),
    ).toBe(0); // keywords never become messages

    const start = await sms("start");
    expect(start.xml).toContain("resubscribed");
    expect(await db.smsOptOut.findUnique({ where: { phone: PHONE } })).toBeNull();
    expect((await db.contact.findFirstOrThrow({ where: { clientId } })).notifySms).toBe(true);
    expect((await sendSms({ to: PHONE, body: "back on" })).status).toBe("sent");
  });
});

describe("email, chat and SLA policy", () => {
  it("emails open a ticket (with an acknowledgement); replies with [T-n] from the same sender thread", async () => {
    expect(
      await inboundEmail({
        FromFull: { Email: EMAIL, Name: "Robin" },
        Subject: "Invoice question",
        TextBody: "Why was I charged twice?",
        MessageID: `<a-${tag}@mail>`,
      }),
    ).toMatchObject({ outcome: "ticket" });
    const t = await db.ticket.findFirstOrThrow({
      where: { contactEmail: EMAIL, channel: "EMAIL" },
    });
    ticketIds.add(t.id);
    expect(t.clientId).toBe(clientId);
    expect(
      await inboundEmail({
        FromFull: { Email: EMAIL },
        Subject: `Re: [T-${t.number}] Invoice question`,
        TextBody: "Never mind, found it.\n\nOn Mon, someone wrote:\n> old",
        MessageID: `<b-${tag}@mail>`,
      }),
    ).toMatchObject({ outcome: "message", ticketId: t.id });
    const msgs = await db.ticketMessage.findMany({
      where: { ticketId: t.id },
      orderBy: { createdAt: "asc" },
    });
    expect(msgs.at(-1)!.body).toBe("Never mind, found it.");
    // Same Message-ID again: ignored. A stranger quoting the ticket number gets their own ticket.
    expect(
      await inboundEmail({
        FromFull: { Email: EMAIL },
        Subject: `Re: [T-${t.number}]`,
        TextBody: "dup",
        MessageID: `<b-${tag}@mail>`,
      }),
    ).toMatchObject({ outcome: "duplicate" });
    const stranger = await inboundEmail({
      FromFull: { Email: `x.${tag}@example.com` },
      Subject: `Re: [T-${t.number}] hi`,
      TextBody: "hello",
      MessageID: `<c-${tag}@mail>`,
    });
    expect(stranger.outcome).toBe("ticket");
    expect(stranger.ticketId).not.toBe(t.id);
    ticketIds.add(stranger.ticketId!);
  });

  it("website chat: visitor sees public replies, never internal notes", async () => {
    const s = await startChat(
      { name: "Visitor", email: "", message: `Do you clean offices? ${tag}` },
      `10.9.${digits.slice(0, 2)}.1`,
    );
    if (!s.ok) throw new Error(s.error);
    const t = await db.ticket.findFirstOrThrow({
      where: {
        channel: "CHAT",
        subject: { contains: "Do you clean offices" },
        contactName: "Visitor",
      },
      orderBy: { createdAt: "desc" },
    });
    ticketIds.add(t.id);
    expect((await postChat(s.token, { message: "In Leslieville" })).ok).toBe(true);
    await replyToTicket(office, {
      ticketId: t.id,
      mode: "note",
      body: "Lead for the commercial team",
    });
    expect(
      await replyToTicket(office, {
        ticketId: t.id,
        mode: "reply",
        body: "Yes we do! What's the square footage?",
      }),
    ).toMatchObject({ ok: true, message: "Reply posted" });
    const poll = await pollChat(s.token);
    expect(poll!.messages.map((m) => [m.from, m.body])).toEqual([
      ["you", `Do you clean offices? ${tag}`],
      ["you", "In Leslieville"],
      ["team", "Yes we do! What's the square footage?"],
    ]);
    expect(await pollChat("not-a-real-token-123456789")).toBeNull();
  });

  it("SLA policy: per-type override for a priority", async () => {
    expect(
      (
        await saveSlaPolicy(office, {
          ticketHours: { URGENT: 2, HIGH: 8, NORMAL: 24, LOW: 72 },
          typeHours: { DAMAGE: { NORMAL: 4 } },
          atRiskMinutes: 90,
        })
      ).ok,
    ).toBe(true);
    const now = new Date();
    const t = await openTicket({
      channel: "PHONE",
      type: "DAMAGE",
      priority: "NORMAL",
      subject: `SLA ${tag}`,
      body: "x",
      authorType: "OFFICE",
      clientId,
      now,
    });
    ticketIds.add(t.id);
    expect(t.slaDueAt!.getTime() - now.getTime()).toBe(4 * 3_600_000);
  });
});
