/**
 * Lead → quote → e-sign → client + recurring jobs, against the real database:
 * the office drafts and sends a bi-weekly quote, the prospect accepts it in the portal (ticking one
 * optional item), and the lead becomes a Won client with a plan and 8 weeks of jobs.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS, type Permission } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { acceptQuote } from "@/server/services/portal/quotes";
import { scopeFor } from "@/server/services/portal/scope";
import { torontoYmd, addDaysYmd } from "@/server/services/pricing-time";

import { moveLead } from "./lead-actions";
import { createDraft, reviseQuote, saveQuote } from "./quotes";
import { sendQuote } from "./quote-send";

const tag = `crm-${Date.now()}`;
const email = `${tag}@example.com`;
let office: { id: string; permissions: ReadonlySet<Permission>; name: string };
let leadId: string;
let serviceId: string;

beforeAll(async () => {
  const u = await db.user.findFirstOrThrow({
    where: { roles: { some: { role: { key: "OFFICE_MANAGER" } } } },
  });
  office = {
    id: u.id,
    name: u.name ?? "Office",
    permissions: new Set(ROLE_PERMISSIONS.OFFICE_MANAGER),
  };
  serviceId = (await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } })).id;
  const lead = await db.lead.create({
    data: {
      source: "WEBSITE_FORM",
      firstName: "Quinn",
      lastName: tag,
      email,
      phone: "4165550199",
      propertyType: "HOUSE",
      serviceId,
      postalCode: "P3A 1A1",
      addressLine1: "12 Test Ave",
      city: "Sudbury",
      bedrooms: 3,
      bathrooms: 2,
      frequency: "BIWEEKLY",
      slaDueAt: new Date(Date.now() + 3_600_000),
    },
  });
  leadId = lead.id;
});

afterAll(async () => {
  const lead = await db.lead.findUnique({ where: { id: leadId } });
  const clientId = lead?.clientId;
  if (clientId) {
    await db.job.deleteMany({ where: { clientId } });
    await db.recurringPlan.deleteMany({ where: { clientId } });
  }
  await db.quote.deleteMany({ where: { leadId } });
  await db.lead.deleteMany({ where: { id: leadId } });
  if (clientId) await db.client.deleteMany({ where: { id: clientId } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
});

describe("lead to won client", () => {
  let quoteId: string;
  const start = addDaysYmd(torontoYmd(new Date()), 5);

  it("Lost needs a reason; a quote can't be sent without a service line and start date", async () => {
    expect(await moveLead(office, leadId, "LOST", null)).toMatchObject({ ok: false });
    const d = await createDraft(office, { leadId });
    expect(d.ok).toBe(true);
    quoteId = (d as { quoteId: string }).quoteId;
    const q = await db.quote.findUniqueOrThrow({ where: { id: quoteId } });
    expect(q.number).toMatch(/^Q-\d{4}-\d{4}$/);
    expect(q.status).toBe("DRAFT");
    await db.quote.update({ where: { id: quoteId }, data: { startDate: null } });
    const r = await sendQuote(office, quoteId);
    expect(r.ok).toBe(false);
  });

  it("saves a bi-weekly draft with an optional item and a 10% discount", async () => {
    const r = await saveQuote(office, quoteId, {
      title: "Quinn — bi-weekly clean",
      frequency: "BIWEEKLY",
      startDate: start,
      windowStartMinute: 540,
      expiresOn: addDaysYmd(start, 20),
      discountMode: "percent",
      discountValue: 10,
      lines: [
        {
          serviceId,
          description: "Bi-weekly clean",
          quantity: 1,
          unitPriceCents: 15000,
          isOptional: false,
        },
        { description: "Inside the oven", quantity: 1, unitPriceCents: 4000, isOptional: true },
      ],
    });
    expect(r).toEqual({ ok: true });
    const q = await db.quote.findUniqueOrThrow({ where: { id: quoteId } });
    expect(q).toMatchObject({
      subtotalCents: 15000,
      discountBps: 1000,
      discountCents: 1500,
      taxCents: 1755,
      totalCents: 15255,
    });
  });

  it("send creates the prospect account (client LEAD + CLIENT login) and moves the lead to Quote sent", async () => {
    const r = await sendQuote(office, quoteId);
    expect(r).toEqual({ ok: true, emailedTo: email });
    const lead = await db.lead.findUniqueOrThrow({
      where: { id: leadId },
      include: { client: true },
    });
    expect(lead.status).toBe("QUOTE_SENT");
    expect(lead.firstRespondedAt).not.toBeNull();
    expect(lead.client?.status).toBe("LEAD");
    const user = await db.user.findUniqueOrThrow({
      where: { email },
      include: { roles: { include: { role: true } }, contact: true },
    });
    expect(user.roles.map((r) => r.role.key)).toEqual(["CLIENT"]);
    expect(user.contact?.clientId).toBe(lead.clientId);
    expect((await db.quote.findUniqueOrThrow({ where: { id: quoteId } })).status).toBe("SENT");
  });

  it("revising creates v2 and sending it supersedes v1", async () => {
    const r = await reviseQuote(office, quoteId);
    expect(r.ok).toBe(true);
    const v2 = (r as { quoteId: string }).quoteId;
    const q2 = await db.quote.findUniqueOrThrow({ where: { id: v2 }, include: { lines: true } });
    expect(q2).toMatchObject({ version: 2, status: "DRAFT", parentQuoteId: quoteId });
    expect(q2.lines).toHaveLength(2);
    expect((await sendQuote(office, v2)).ok).toBe(true);
    expect((await db.quote.findUniqueOrThrow({ where: { id: quoteId } })).status).toBe(
      "SUPERSEDED",
    );
    quoteId = v2;
  });

  it("the client accepts in the portal → Won, active client, property, bi-weekly plan and jobs 8 weeks ahead", async () => {
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const scope = (await scopeFor(
      { id: user.id, roles: ["CLIENT"], permissions: new Set(ROLE_PERMISSIONS.CLIENT) },
      null,
    ))!;
    const oven = await db.quoteLine.findFirstOrThrow({ where: { quoteId, isOptional: true } });
    const r = await acceptQuote(
      scope,
      quoteId,
      { name: "Quinn Test", agree: true, optionalLineIds: [oven.id] },
      { ip: "127.0.0.1", userAgent: "vitest" },
    );
    expect(r).toEqual({ ok: true });

    const q = await db.quote.findUniqueOrThrow({ where: { id: quoteId } });
    // 150 + 40 = 190, −10% = 171, +13% HST = 193.23
    expect(q).toMatchObject({
      status: "ACCEPTED",
      signatureName: "Quinn Test",
      subtotalCents: 19000,
      discountCents: 1900,
      taxCents: 2223,
      totalCents: 19323,
    });
    const lead = await db.lead.findUniqueOrThrow({
      where: { id: leadId },
      include: { client: { include: { properties: true } } },
    });
    expect(lead.status).toBe("WON");
    expect(lead.convertedAt).not.toBeNull();
    expect(lead.client?.status).toBe("ACTIVE");
    expect(lead.client?.properties[0]).toMatchObject({
      line1: "12 Test Ave",
      postalCode: "P3A 1A1",
      fsa: "P3A",
    });

    const plan = await db.recurringPlan.findFirstOrThrow({
      where: { quoteId },
      include: { jobs: { orderBy: { serviceDate: "asc" } } },
    });
    expect(plan).toMatchObject({
      frequency: "BIWEEKLY",
      priceCents: 19323,
      windowStartMinute: 540,
    });
    expect(plan.jobs.length).toBeGreaterThanOrEqual(4);
    expect(plan.jobs[0]!.serviceDate.toISOString().slice(0, 10)).toBe(start);
    expect(plan.jobs[1]!.serviceDate.toISOString().slice(0, 10)).toBe(addDaysYmd(start, 14));
    expect(
      plan.jobs.every(
        (j) => j.status === "CONFIRMED" && j.totalCents === 19323 && j.quoteId === quoteId,
      ),
    ).toBe(true);
    expect(
      plan.jobs.at(-1)!.serviceDate.toISOString().slice(0, 10) <=
        addDaysYmd(torontoYmd(new Date()), 56),
    ).toBe(true);
  });

  it("is idempotent: accepting again changes nothing", async () => {
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    const scope = (await scopeFor(
      { id: user.id, roles: ["CLIENT"], permissions: new Set(ROLE_PERMISSIONS.CLIENT) },
      null,
    ))!;
    const before = await db.job.count({ where: { quoteId } });
    expect((await acceptQuote(scope, quoteId, { name: "Quinn Test", agree: true }, {})).ok).toBe(
      false,
    );
    expect(await db.job.count({ where: { quoteId } })).toBe(before);
  });
});
