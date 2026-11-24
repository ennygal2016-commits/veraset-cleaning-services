/**
 * Access control: a client can only ever reach their own records. Two clients are created; every
 * portal read and write is attempted against the other client's job, invoice, ticket, quote and
 * property, and must find nothing / change nothing.
 */
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";

import {
  cancelBooking,
  changeQuote,
  getBooking,
  listBookings,
  rescheduleBooking,
  updateJobNotes,
} from "./bookings";
import { getInvoice, invoicePaymentIntent, listInvoices } from "./invoices";
import { pausePlan } from "./plans";
import { getProperty, saveProperty, setCleanerPreference } from "./properties";
import { acceptQuote, getQuote, listQuotes } from "./quotes";
import { submitRating } from "./ratings";
import { getJobReport } from "./reports";
import { scopeFor, type PortalScope } from "./scope";
import { createTicket, getTicket, listTickets, replyToTicket } from "./support";

const tag = `acl-${Date.now()}`;
type World = Awaited<ReturnType<typeof makeClient>>;
let a: World;
let b: World;
let scopeA: PortalScope;
let scopeSite: PortalScope;
const created = { users: [] as string[], clients: [] as string[] };

async function makeClient(name: string, opts: { siteContact?: boolean } = {}) {
  const roles = await db.role.findMany({ where: { key: { in: ["CLIENT", "CLIENT_CONTACT"] } } });
  const role = (k: string) => roles.find((r) => r.key === k)!.id;
  const service = await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } });
  const user = await db.user.create({
    data: {
      email: `${name}-${tag}@example.com`,
      name,
      roles: { create: { roleId: role("CLIENT") } },
    },
  });
  created.users.push(user.id);
  const client = await db.client.create({
    data: {
      displayName: name,
      email: user.email,
      type: "COMMERCIAL",
      contacts: {
        create: { firstName: name, email: user.email, isPrimary: true, userId: user.id },
      },
    },
    include: { contacts: true },
  });
  created.clients.push(client.id);
  const [p1, p2] = await Promise.all(
    ["1 Alpha St", "2 Beta St"].map((line1) =>
      db.property.create({
        data: { clientId: client.id, line1, city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
      }),
    ),
  );
  const job = (propertyId: string, status: "CONFIRMED" | "COMPLETED", days: number) => {
    const start = new Date(Date.now() + days * 86_400_000);
    return db.job.create({
      data: {
        clientId: client.id,
        propertyId,
        serviceId: service.id,
        status,
        serviceDate: new Date(start.toISOString().slice(0, 10)),
        windowStart: start,
        windowEnd: new Date(start.getTime() + 7_200_000),
        estimatedMinutes: 120,
        subtotalCents: 15000,
        taxCents: 1950,
        totalCents: 16950,
        pricingSnapshot: {},
        completedAt: status === "COMPLETED" ? start : null,
      },
    });
  };
  const upcoming = await job(p1!.id, "CONFIRMED", 10);
  const done = await job(p1!.id, "COMPLETED", -2);
  const otherSite = await job(p2!.id, "CONFIRMED", 12);
  const plan = await db.recurringPlan.create({
    data: {
      clientId: client.id,
      propertyId: p1!.id,
      serviceId: service.id,
      frequency: "BIWEEKLY",
      rrule: "FREQ=WEEKLY;INTERVAL=2",
      startDate: new Date(),
      windowStartMinute: 540,
      priceCents: 15000,
      pricingSnapshot: {},
    },
  });
  const invoice = await db.invoice.create({
    data: {
      number: `INV-${tag}-${name}`,
      clientId: client.id,
      status: "SENT",
      issueDate: new Date(),
      dueDate: new Date(Date.now() + 86_400_000),
      subtotalCents: 15000,
      taxCents: 1950,
      totalCents: 16950,
    },
  });
  const ticket = await db.ticket.create({
    data: {
      type: "GENERAL",
      subject: `Ticket ${name}`,
      clientId: client.id,
      propertyId: p1!.id,
      messages: { create: { authorType: "CLIENT", body: "Hello" } },
    },
  });
  const quote = await db.quote.create({
    data: {
      number: `Q-${tag}-${name}`,
      status: "SENT",
      clientId: client.id,
      title: `Quote ${name}`,
      totalCents: 10000,
    },
  });

  let siteUser: { id: string } | null = null;
  if (opts.siteContact) {
    siteUser = await db.user.create({
      data: {
        email: `site-${name}-${tag}@example.com`,
        roles: { create: { roleId: role("CLIENT_CONTACT") } },
      },
    });
    created.users.push(siteUser.id);
    await db.contact.create({
      data: {
        clientId: client.id,
        firstName: "Site",
        userId: siteUser.id,
        properties: { connect: { id: p1!.id } },
      },
    });
  }
  return {
    user,
    client,
    p1: p1!,
    p2: p2!,
    upcoming,
    done,
    otherSite,
    plan,
    invoice,
    ticket,
    quote,
    siteUser,
  };
}

const asClient = (id: string) => ({
  id,
  roles: ["CLIENT"],
  permissions: new Set(ROLE_PERMISSIONS.CLIENT),
});
const asSite = (id: string) => ({
  id,
  roles: ["CLIENT_CONTACT"],
  permissions: new Set(ROLE_PERMISSIONS.CLIENT_CONTACT),
});

beforeAll(async () => {
  a = await makeClient("Alice", { siteContact: true });
  b = await makeClient("Bob");
  scopeA = (await scopeFor(asClient(a.user.id), null))!;
  scopeSite = (await scopeFor(asSite(a.siteUser!.id), null))!;
});

afterAll(async () => {
  for (const clientId of created.clients) {
    await db.ticket.deleteMany({ where: { clientId } });
    await db.review.deleteMany({ where: { clientId } });
    await db.payment.deleteMany({ where: { clientId } });
    await db.invoice.deleteMany({ where: { clientId } });
    await db.quote.deleteMany({ where: { clientId } });
    await db.cleanerPreference.deleteMany({ where: { clientId } });
    await db.job.deleteMany({ where: { clientId } });
    await db.recurringPlan.deleteMany({ where: { clientId } });
    await db.consentRecord.deleteMany({ where: { clientId } });
    await db.privacyRequest.deleteMany({ where: { clientId } });
    await db.property.deleteMany({ where: { clientId } });
    await db.client.delete({ where: { id: clientId } });
  }
  // AuditLog is append-only (DB trigger): deleting the users nulls actorId and keeps the history.
  await db.user.deleteMany({ where: { id: { in: created.users } } });
  await db.$disconnect();
});

describe("a client cannot read another client's records", () => {
  it("own records are visible (sanity check)", async () => {
    expect(await getBooking(scopeA, a.upcoming.id)).not.toBeNull();
    expect(await getInvoice(scopeA, a.invoice.id)).not.toBeNull();
    expect(await getJobReport(scopeA, a.done.id)).not.toBeNull();
  });
  it("job", async () => {
    expect(await getBooking(scopeA, b.upcoming.id)).toBeNull();
    expect(await getJobReport(scopeA, b.done.id)).toBeNull();
    expect(await changeQuote(scopeA, b.upcoming.id)).toBeNull();
    const ids = (await listBookings(scopeA, "upcoming")).map((j) => j.id);
    expect(ids).toContain(a.upcoming.id);
    expect(ids).not.toContain(b.upcoming.id);
  });
  it("invoice", async () => {
    expect(await getInvoice(scopeA, b.invoice.id)).toBeNull();
    expect((await listInvoices(scopeA)).map((i) => i.id)).not.toContain(b.invoice.id);
    expect((await invoicePaymentIntent(scopeA, b.invoice.id)).ok).toBe(false);
  });
  it("ticket, quote, property", async () => {
    expect(await getTicket(scopeA, b.ticket.id)).toBeNull();
    expect((await listTickets(scopeA)).map((t) => t.id)).not.toContain(b.ticket.id);
    expect(await getQuote(scopeA, b.quote.id)).toBeNull();
    expect((await listQuotes(scopeA)).map((q) => q.id)).not.toContain(b.quote.id);
    expect(await getProperty(scopeA, b.p1.id)).toBeNull();
  });
  it("a forged location switcher cookie is ignored", async () => {
    const spoofed = await scopeFor(asClient(a.user.id), b.p1.id);
    expect(spoofed!.activePropertyId).toBeNull();
    expect(await getBooking(spoofed!, b.upcoming.id)).toBeNull();
  });
});

describe("a client cannot change another client's records", () => {
  it("bookings and plans", async () => {
    expect((await cancelBooking(scopeA, b.upcoming.id, 0, "cancel", undefined)).ok).toBe(false);
    expect(
      (await rescheduleBooking(scopeA, b.upcoming.id, new Date(Date.now() + 20 * 86_400_000), 0))
        .ok,
    ).toBe(false);
    expect((await updateJobNotes(scopeA, b.upcoming.id, "hacked")).ok).toBe(false);
    expect(
      (
        await pausePlan(
          scopeA,
          b.plan.id,
          new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
        )
      ).ok,
    ).toBe(false);
    const after = await db.job.findUniqueOrThrow({ where: { id: b.upcoming.id } });
    expect(after.status).toBe("CONFIRMED");
    expect(after.instructions).toBeNull();
    expect((await db.recurringPlan.findUniqueOrThrow({ where: { id: b.plan.id } })).status).toBe(
      "ACTIVE",
    );
  });
  it("ratings, tickets, quotes, properties", async () => {
    expect(
      (await submitRating(scopeA, b.done.id, { rating: 1, tags: [], comment: "x", tipCents: 0 }))
        .ok,
    ).toBe(false);
    expect((await db.job.findUniqueOrThrow({ where: { id: b.done.id } })).ratedAt).toBeNull();
    expect((await replyToTicket(scopeA, b.ticket.id, { body: "hi" }, [])).ok).toBe(false);
    expect(await db.ticketMessage.count({ where: { ticketId: b.ticket.id } })).toBe(1);
    const t = await createTicket(
      scopeA,
      {
        type: "COMPLAINT",
        subject: "About someone else's job",
        body: "Testing access",
        jobId: b.done.id,
      },
      [],
    );
    expect(t.ok).toBe(false);
    expect((await acceptQuote(scopeA, b.quote.id, { name: "Alice", agree: true }, {})).ok).toBe(
      false,
    );
    expect((await db.quote.findUniqueOrThrow({ where: { id: b.quote.id } })).status).toBe("SENT");
    const save = await saveProperty(scopeA, b.p1.id, {
      line1: "Hijacked",
      city: "Sudbury",
      postalCode: "P3A1A1",
      type: "HOUSE",
      bedrooms: 1,
      bathrooms: 1,
      hasPets: false,
      entryMethod: "HOME",
    });
    expect(save.ok).toBe(false);
    expect((await db.property.findUniqueOrThrow({ where: { id: b.p1.id } })).line1).toBe(
      "1 Alpha St",
    );
    expect((await setCleanerPreference(scopeA, b.p1.id, randomUUID(), "BLOCKED")).ok).toBe(false);
  });
});

describe("restricted site contacts see only their assigned location", () => {
  it("bookings at other locations of the same client are hidden", async () => {
    expect(scopeSite.restricted).toBe(true);
    expect(await getBooking(scopeSite, a.upcoming.id)).not.toBeNull();
    expect(await getBooking(scopeSite, a.otherSite.id)).toBeNull();
    expect(await getProperty(scopeSite, a.p2.id)).toBeNull();
  });
  it("no billing or quote access", async () => {
    expect(await getInvoice(scopeSite, a.invoice.id)).toBeNull();
    expect(await listQuotes(scopeSite)).toEqual([]);
  });
});

describe("the happy path still works for the owner", () => {
  it("a 2-star rating creates a RECLEAN ticket from the RATING channel", async () => {
    const r = await submitRating(scopeA, a.done.id, {
      rating: 2,
      tags: ["Missed areas"],
      comment: "Kitchen floor was missed",
      tipCents: 0,
    });
    expect(r).toMatchObject({ ok: true });
    const ticket = await db.ticket.findFirstOrThrow({
      where: { jobId: a.done.id, channel: "RATING" },
    });
    expect(ticket).toMatchObject({ type: "RECLEAN", priority: "HIGH", clientId: a.client.id });
    expect((await submitRating(scopeA, a.done.id, { rating: 5, tags: [], tipCents: 0 })).ok).toBe(
      false,
    ); // only once
  });
});
