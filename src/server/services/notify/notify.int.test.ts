/**
 * Notification engine against the real database (Phase 17 "done when"): a confirmed booking sends the
 * confirmation email (+ .ics) and SMS; reminders fire at 48 h and 24 h on a fake clock (once each);
 * editing a template changes the next message; SMS quiet hours, client preferences, a disabled
 * channel, Postmark/Twilio delivery statuses, and signed outgoing webhooks with retries.
 */
import { createServer, type Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { torontoAt } from "@/lib/notify-rules";
import { db } from "@/server/db";

const enqueued = vi.hoisted(
  () => [] as { name: string; data: unknown; opts: { delay?: number; jobId?: string } }[],
);
vi.mock("@/server/jobs/queues", async (orig) => ({
  ...(await orig<typeof import("@/server/jobs/queues")>()),
  enqueue: vi.fn(
    async (name: string, data: unknown, opts: { delay?: number; jobId?: string } = {}) => {
      enqueued.push({ name, data, opts });
      return { id: opts.jobId ?? name };
    },
  ),
}));

const { sendBookingConfirmation } = await import("@/server/services/booking-notify");
const { deliver, notify, sweepNotifications } = await import("./engine");
const { sendDueReminder } = await import("./job-events");
const { postmarkEvent, twilioStatus } = await import("./status");
const { deleteEndpoint, emitEvent, retryWebhooks, saveEndpoint, verifySignature } =
  await import("./webhooks-out");
const { ROLE_PERMISSIONS } = await import("@/server/auth/permissions");

const tag = `ntf${Date.now()}`;
const digits = String(Date.now()).slice(-7);
const PHONE = `+1647${digits}`;
const EMAIL = `${tag}@example.com`;
let clientId: string | undefined;
let contactId: string | undefined;
let jobId: string | undefined;
let start: Date;
let templateBefore: { id: string; body: string } | null = null;
let server: Server | undefined;
let endpointId: string | undefined;
const received: { headers: Record<string, string | string[] | undefined>; body: string }[] = [];
let failNext = 0;

const rows = (where: object = {}) =>
  db.notification.findMany({ where: { clientId, ...where }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  const service = await db.service.findFirstOrThrow({
    where: { slug: "regular-cleaning" },
    select: { id: true },
  });
  const c = await db.client.create({
    data: {
      displayName: `Ntf ${tag}`,
      email: EMAIL,
      contacts: { create: { firstName: "Sam", email: EMAIL, phone: PHONE, isPrimary: true } },
      properties: {
        create: { line1: "3 Notify Rd", city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
      },
    },
    include: { properties: true, contacts: true },
  });
  clientId = c.id;
  contactId = c.contacts[0]!.id;
  // Visit a week from now at 10:00 Toronto, confirmed now.
  const day = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  start = torontoAt(day, 10 * 60);
  jobId = (
    await db.job.create({
      data: {
        clientId: c.id,
        propertyId: c.properties[0]!.id,
        serviceId: service.id,
        status: "CONFIRMED",
        confirmedAt: new Date(),
        serviceDate: new Date(`${day}T00:00:00Z`),
        windowStart: start,
        windowEnd: new Date(start.getTime() + 7_200_000),
        estimatedMinutes: 180,
        subtotalCents: 18000,
        taxCents: 2340,
        totalCents: 20340,
        pricingSnapshot: { lines: [] },
      },
    })
  ).id;
  const t = await db.messageTemplate.findFirst({
    where: { key: "booking.reminder_24h", channel: "SMS" },
  });
  templateBefore = t ? { id: t.id, body: t.body } : null;
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ headers: req.headers, body });
      res.statusCode = failNext-- > 0 ? 500 : 200;
      res.end("ok");
    });
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
});

afterAll(async () => {
  if (templateBefore)
    await db.messageTemplate.update({
      where: { id: templateBefore.id },
      data: { body: templateBefore.body, enabled: true },
    });
  await db.messageTemplate.updateMany({
    where: { key: "job.completed", channel: "EMAIL" },
    data: { enabled: true },
  });
  if (endpointId) {
    await db.webhookDelivery.deleteMany({ where: { endpointId } });
    await db.webhookEndpoint.deleteMany({ where: { id: endpointId } });
  }
  if (clientId) {
    await db.notification.deleteMany({ where: { clientId } });
    await db.job.deleteMany({ where: { clientId } });
    await db.property.deleteMany({ where: { clientId } });
    await db.contact.deleteMany({ where: { clientId } });
    await db.client.deleteMany({ where: { id: clientId } });
  }
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  await db.$disconnect();
});

describe("booking confirmation + reminders + templates", () => {
  it("a confirmed booking sends the email (with .ics) and the SMS, logged as SENT", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(torontoAt(new Date().toISOString().slice(0, 10), 12 * 60)); // midday: no quiet hours
    enqueued.length = 0;
    await sendBookingConfirmation(jobId!);
    vi.useRealTimers();
    const sent = await rows({ event: "booking.confirmed" });
    expect(sent.map((n) => [n.channel, n.status, n.toAddress])).toEqual(
      expect.arrayContaining([
        ["EMAIL", "SENT", EMAIL],
        ["SMS", "SENT", PHONE],
      ]),
    );
    const email = sent.find((n) => n.channel === "EMAIL")!;
    expect(email.subject).toMatch(/^You're booked: /);
    expect(email.body).toContain("Hi Sam, you're all set.");
    expect(
      (email.payload as { attachments: { filename: string; content: string }[] }).attachments[0],
    ).toMatchObject({ filename: "brightnest-booking.ics" });
    expect(email.providerMessageId).toMatch(/^console-/);
    expect(sent.find((n) => n.channel === "SMS")!.body).toMatch(/you're booked for .+ \(J-\d+\)/);
    // Reminders were planned as delayed checks at 48 h and 24 h before the window.
    const planned = enqueued
      .filter((e) => e.name === "notify.reminder")
      .map((e) => (e.data as { kind: string }).kind);
    expect(planned.sort()).toEqual(["24h", "48h"]);
    // Sending again (webhook + browser both finalise) doesn't duplicate.
    await sendBookingConfirmation(jobId!);
    expect(await db.notification.count({ where: { clientId, event: "booking.confirmed" } })).toBe(
      2,
    );
  });

  it("reminders fire at 48 h and 24 h (fake clock), once each, and a template edit changes the next one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const at = (hoursBefore: number) =>
      vi.setSystemTime(new Date(start.getTime() - hoursBefore * 3_600_000));
    const log: string[] = [];
    for (const h of [72, 49, 47, 46, 30]) {
      at(h);
      const r = await sendDueReminder(jobId!);
      if (r) log.push(`${h}:${r}`);
    }
    // The office edits the 24 h SMS before it goes out.
    await db.messageTemplate.updateMany({
      where: { key: "booking.reminder_24h", channel: "SMS" },
      data: { body: "{{company.name}}: tomorrow {{job.window}}! Edited {{recipient.firstName}}." },
    });
    for (const h of [23, 12, 2]) {
      at(h);
      const r = await sendDueReminder(jobId!);
      if (r) log.push(`${h}:${r}`);
    }
    vi.useRealTimers();
    expect(log).toEqual(["47:48h", "46:48h", "30:48h", "23:24h", "12:24h", "2:24h"]); // due windows re-checked, but…
    const r48 = await rows({ event: "booking.reminder_48h" });
    const r24 = await rows({ event: "booking.reminder_24h" });
    expect(r48.map((n) => n.channel).sort()).toEqual(["EMAIL", "SMS"]); // …one message per channel (deduped)
    expect(r24.map((n) => n.channel).sort()).toEqual(["EMAIL", "SMS"]);
    expect(r24.find((n) => n.channel === "SMS")!.body).toMatch(/: tomorrow .+! Edited Sam\.$/);
  });
});

describe("rules: quiet hours, preferences, disabled channels", () => {
  it("an SMS at 22:00 waits for 08:00; a same-day update goes now", async () => {
    const night = torontoAt("2026-12-01", 22 * 60);
    const [late] = (
      await notify(
        "booking.reminder_24h",
        { contact: contactId! },
        { job: { window: "9–11", isToday: false } },
        { now: night, dedupe: `${tag}-q1`, channels: ["SMS"] },
      )
    ).slice(0, 1);
    const row = await db.notification.findUniqueOrThrow({ where: { id: late! } });
    expect(row).toMatchObject({ status: "QUEUED" });
    expect(row.scheduledFor!.toISOString()).toBe(torontoAt("2026-12-02", 8 * 60).toISOString());
    expect(
      enqueued.some(
        (e) =>
          e.name === "notify.deliver" &&
          (e.data as { notificationId: string }).notificationId === late,
      ),
    ).toBe(true);
    const [now] = await notify(
      "job.on_the_way",
      { contact: contactId! },
      { job: { team: "Maria", eta: "10:20", isToday: true } },
      { now: night, dedupe: `${tag}-q2` },
    );
    expect(await db.notification.findUniqueOrThrow({ where: { id: now! } })).toMatchObject({
      status: "SENT",
      scheduledFor: null,
    });
  });

  it("client preferences and a switched-off channel suppress messages (logged as SUPPRESSED)", async () => {
    await db.contact.update({
      where: { id: contactId },
      data: { notificationPrefs: { reminders: { sms: false } } },
    });
    const ids = await notify(
      "booking.reminder_48h",
      { contact: contactId! },
      { job: { window: "9–11" } },
      { dedupe: `${tag}-p` },
    );
    const out = await db.notification.findMany({ where: { id: { in: ids } } });
    expect(out.map((n) => [n.channel, n.status]).sort()).toEqual([
      ["EMAIL", "SENT"],
      ["SMS", "SUPPRESSED"],
    ]);
    expect(out.find((n) => n.channel === "SMS")!.error).toContain("notification settings");
    await db.contact.update({ where: { id: contactId }, data: { notificationPrefs: {} } });
    await db.messageTemplate.updateMany({
      where: { key: "job.completed", channel: "EMAIL" },
      data: { enabled: false },
    });
    expect(
      await notify("job.completed", { contact: contactId! }, { job: {} }, { dedupe: `${tag}-off` }),
    ).toEqual([]);
  });

  it("scheduled messages are delivered by the sweep once due", async () => {
    const [id] = await notify(
      "job.rating_request",
      { contact: contactId! },
      { job: { rateUrl: "https://x" } },
      { sendAt: new Date(Date.now() + 3_600_000), dedupe: `${tag}-s`, channels: ["EMAIL"] },
    );
    expect(await deliver(id!)).toBe("not_due");
    expect(
      (await sweepNotifications(new Date(Date.now() + 2 * 3_600_000))).due,
    ).toBeGreaterThanOrEqual(1);
    expect(await db.notification.findUniqueOrThrow({ where: { id: id! } })).toMatchObject({
      status: "SENT",
    });
  });
});

describe("delivery log statuses", () => {
  it("Postmark delivery/bounce and Twilio delivered/undelivered move the status forward only", async () => {
    const email = (await rows({ event: "booking.confirmed", channel: "EMAIL" }))[0]!;
    const sms = (await rows({ event: "booking.confirmed", channel: "SMS" }))[0]!;
    await postmarkEvent({
      RecordType: "Delivery",
      MessageID: email.providerMessageId!,
      DeliveredAt: new Date().toISOString(),
    });
    expect(await db.notification.findUniqueOrThrow({ where: { id: email.id } })).toMatchObject({
      status: "DELIVERED",
    });
    await postmarkEvent({
      RecordType: "Bounce",
      MessageID: email.providerMessageId!,
      Type: "HardBounce",
      Description: "Mailbox does not exist",
    });
    expect(await db.notification.findUniqueOrThrow({ where: { id: email.id } })).toMatchObject({
      status: "BOUNCED",
      error: "HardBounce: Mailbox does not exist",
    });
    await twilioStatus(sms.providerMessageId!, "delivered");
    await twilioStatus(sms.providerMessageId!, "sent"); // late "sent" doesn't go backwards
    expect(await db.notification.findUniqueOrThrow({ where: { id: sms.id } })).toMatchObject({
      status: "DELIVERED",
    });
  });
});

describe("outgoing webhooks", () => {
  it("signed POSTs to subscribers; failures retry with backoff", async () => {
    const owner = await db.user.findFirstOrThrow({
      where: { roles: { some: { role: { key: "OWNER" } } } },
      select: { id: true },
    });
    const admin = { id: owner.id, permissions: new Set(ROLE_PERMISSIONS.OWNER) };
    const port = (server!.address() as { port: number }).port;
    const saved = await saveEndpoint(admin, {
      url: `http://127.0.0.1:${port}/hook`,
      events: ["invoice.paid"],
      description: tag,
    });
    if (!saved.ok) throw new Error(saved.error);
    endpointId = saved.id;
    expect(saved.secret).toMatch(/^whsec_/);
    expect(await emitEvent("job.completed", { jobId: "x" })).toBe(
      0 +
        (await db.webhookEndpoint.count({
          where: {
            active: true,
            deletedAt: null,
            id: { not: endpointId },
            OR: [{ events: { has: "job.completed" } }, { events: { isEmpty: true } }],
          },
        })),
    ); // not subscribed
    failNext = 1;
    await emitEvent("invoice.paid", { invoiceId: "inv-1", totalCents: 11300 });
    const d = await db.webhookDelivery.findFirstOrThrow({ where: { endpointId } });
    expect(d).toMatchObject({ status: "PENDING", attempts: 1, lastStatusCode: 500 });
    expect(d.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
    await retryWebhooks(new Date(Date.now() + 2 * 60_000));
    expect(await db.webhookDelivery.findUniqueOrThrow({ where: { id: d.id } })).toMatchObject({
      status: "SUCCEEDED",
      attempts: 2,
      lastStatusCode: 200,
    });
    const last = received.at(-1)!;
    expect(last.headers["brightnest-event"]).toBe("invoice.paid");
    expect(
      verifySignature(saved.secret!, last.body, String(last.headers["brightnest-signature"])),
    ).toBe(true);
    expect(
      verifySignature("whsec_wrong", last.body, String(last.headers["brightnest-signature"])),
    ).toBe(false);
    expect(JSON.parse(last.body)).toMatchObject({
      id: d.id,
      event: "invoice.paid",
      data: { invoiceId: "inv-1" },
    });
    expect((await deleteEndpoint(admin, endpointId)).ok).toBe(true);
  });
});
