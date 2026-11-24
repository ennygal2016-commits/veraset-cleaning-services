/**
 * Clients module against the real database: 500-row CSV import with per-row errors, the logged
 * reveal of access codes, merging duplicates (every relation moves), PIPEDA anonymisation that
 * keeps invoices, and blacklisted clients being refused online.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { guessMapping } from "@/lib/client-import";
import { ROLE_PERMISSIONS, type Permission } from "@/server/auth/permissions";
import { encrypt } from "@/server/crypto";
import { db } from "@/server/db";
import { getSlots } from "@/server/services/availability";
import { reserveBooking } from "@/server/services/booking";
import { quote, zoneFor } from "@/server/services/pricing";
import { addDaysYmd, torontoYmd } from "@/server/services/pricing-time";

import { revealAccess } from "./contacts";
import { addNote } from "./edit";
import { commitImport, dryRunImport } from "./import";
import { mergeClients } from "./merge";
import { anonymiseClient } from "./privacy";
import { collectClientData } from "./privacy-export";

const tag = `cl${Date.now()}`;
let office: { id: string; permissions: ReadonlySet<Permission> };
const finance = {
  id: "",
  permissions: new Set(ROLE_PERMISSIONS.FINANCE) as ReadonlySet<Permission>,
};
const madeClients: string[] = [];

beforeAll(async () => {
  const u = await db.user.findFirstOrThrow({
    where: { roles: { some: { role: { key: "OFFICE_MANAGER" } } } },
  });
  office = { id: u.id, permissions: new Set(ROLE_PERMISSIONS.OFFICE_MANAGER) };
  finance.id = u.id;
});

afterAll(async () => {
  const ids = [
    ...madeClients,
    ...(
      await db.client.findMany({
        where: { OR: [{ tags: { has: tag } }, { email: { contains: tag } }] },
        select: { id: true },
      })
    ).map((c) => c.id),
  ];
  await db.job.deleteMany({ where: { clientId: { in: ids } } });
  await db.invoice.deleteMany({ where: { clientId: { in: ids } } });
  await db.client.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { email: { contains: tag } } });
  await db.$disconnect();
});

describe("CSV import", () => {
  const header = [
    "First Name",
    "Last Name",
    "Email",
    "Phone",
    "Address",
    "City",
    "Postal Code",
    "Tags",
    "Status",
  ];
  const rows = Array.from({ length: 500 }, (_, i) => {
    const bad = i % 25 === 24; // 20 rows with problems
    return [
      `Imp${i}`,
      tag,
      bad && i % 2 ? "nope" : `imp${i}.${tag}@example.com`,
      bad && !(i % 2) ? "123" : `416555${String(1000 + i).slice(-4)}`,
      `${i} Queen St E`,
      "Toronto",
      bad ? "ZZZ" : "P3A 1A1",
      `${tag}|batch`,
      i === 3 ? "paused" : "",
    ];
  });
  const mapping = guessMapping(header);

  it("dry run validates 500 rows, reports each bad row with its errors, writes nothing", async () => {
    const r = await dryRunImport(office, { rows, mapping });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.summary).toMatchObject({ total: 500, create: 480, errors: 20 });
    const bad = r.results.filter((x) => x.action === "error");
    expect(bad.map((b) => b.row)).toEqual(Array.from({ length: 20 }, (_, k) => 25 * (k + 1)));
    expect(bad[0]!.errors.join(" ")).toMatch(/Postal code "ZZZ"/);
    expect(bad.some((b) => b.errors.some((e) => e.includes("isn't valid")))).toBe(true);
    expect(await db.client.count({ where: { tags: { has: tag } } })).toBe(0);
  });

  it("commit creates 480 clients with contacts and properties; re-import updates instead of duplicating", async () => {
    const r = await commitImport(office, { rows, mapping });
    expect(r.ok && r.summary).toMatchObject({ created: 480, updated: 0, errors: 20 });
    expect(await db.client.count({ where: { tags: { has: tag } } })).toBe(480);
    const one = await db.client.findFirstOrThrow({
      where: { email: `imp3.${tag}@example.com` },
      include: { contacts: true, properties: true },
    });
    expect(one).toMatchObject({ status: "PAUSED", phone: "+14165551003" });
    expect(one.contacts[0]).toMatchObject({ firstName: "Imp3", isPrimary: true });
    expect(one.properties[0]).toMatchObject({ postalCode: "P3A 1A1", fsa: "P3A" });
    const again = await commitImport(office, { rows: rows.slice(0, 10), mapping });
    expect(again.ok && again.summary).toMatchObject({ created: 0, updated: 10 });
    expect(await db.client.count({ where: { tags: { has: tag } } })).toBe(480);
  });

  it("needs import permission", async () => {
    expect((await dryRunImport(finance, { rows, mapping })).ok).toBe(false);
  });
});

describe("reveal access details", () => {
  it("decrypts for an office manager and writes a REVEAL audit entry; refused without permission", async () => {
    const c = await db.client.create({
      data: {
        displayName: `Reveal ${tag}`,
        tags: [tag],
        properties: {
          create: {
            line1: "5 Code St",
            city: "Sudbury",
            postalCode: "P3A 1A1",
            fsa: "P3A",
            accessCodeEnc: encrypt("4321#", "Property.accessCode"),
            alarmCodeEnc: encrypt("9911", "Property.alarmCode"),
          },
        },
      },
      include: { properties: true },
    });
    const p = c.properties[0]!;
    expect(await revealAccess(finance, p.id)).toMatchObject({ ok: false });
    const r = await revealAccess(office, p.id, { ip: "127.0.0.1" });
    expect(r).toMatchObject({
      ok: true,
      accessCode: "4321#",
      alarmCode: "9911",
      accessNotes: null,
    });
    const audit = await db.auditLog.findFirstOrThrow({
      where: { entityType: "Property", entityId: p.id, action: "REVEAL" },
    });
    expect(audit.actorId).toBe(office.id);
    expect(JSON.stringify(audit.after)).not.toContain("4321");
  });
});

describe("merge duplicates", () => {
  it("moves every relation to the survivor, unions tags, soft-deletes the duplicate", async () => {
    const service = await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } });
    const a = await db.client.create({
      data: {
        displayName: `Merge A ${tag}`,
        tags: [tag, "vip"],
        creditBalanceCents: 1000,
        contacts: { create: { firstName: "A", isPrimary: true } },
      },
    });
    const b = await db.client.create({
      data: {
        displayName: `Merge B ${tag}`,
        email: `b.${tag}@example.com`,
        tags: [tag, "pets"],
        creditBalanceCents: 500,
        contacts: { create: { firstName: "B", isPrimary: true } },
        properties: {
          create: { line1: "9 Dup Ave", city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
        },
      },
      include: { properties: true },
    });
    await db.job.create({
      data: {
        clientId: b.id,
        propertyId: b.properties[0]!.id,
        serviceId: service.id,
        status: "COMPLETED",
        serviceDate: new Date("2026-01-05"),
        windowStart: new Date("2026-01-05T14:00:00Z"),
        windowEnd: new Date("2026-01-05T16:00:00Z"),
        estimatedMinutes: 120,
        subtotalCents: 100,
        taxCents: 13,
        totalCents: 113,
        pricingSnapshot: {},
      },
    });
    await db.invoice.create({
      data: {
        number: `INV-${tag}-M`,
        clientId: b.id,
        status: "SENT",
        issueDate: new Date(),
        dueDate: new Date(),
        subtotalCents: 100,
        taxCents: 13,
        totalCents: 113,
      },
    });
    await addNote(office, b.id, "Prefers mornings");

    const r = await mergeClients(office, a.id, b.id);
    expect(r.ok).toBe(true);
    const survivor = await db.client.findUniqueOrThrow({
      where: { id: a.id },
      include: { contacts: true, properties: true, jobs: true, invoices: true, clientNotes: true },
    });
    expect(survivor).toMatchObject({ email: `b.${tag}@example.com`, creditBalanceCents: 1500 });
    expect(survivor.tags.sort()).toEqual([tag, "pets", "vip"].sort());
    expect(survivor.contacts.filter((c) => c.isPrimary).map((c) => c.firstName)).toEqual(["A"]);
    expect([
      survivor.properties.length,
      survivor.jobs.length,
      survivor.invoices.length,
      survivor.clientNotes.length,
    ]).toEqual([1, 1, 1, 1]);
    expect(await db.client.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      mergedIntoId: a.id,
    });
    expect((await db.client.findUniqueOrThrow({ where: { id: b.id } })).deletedAt).not.toBeNull();
    expect(
      await db.auditLog.count({
        where: {
          entityType: "Client",
          entityId: { in: [a.id, b.id] },
          reason: { contains: "Merged" },
        },
      }),
    ).toBe(2);
    expect((await mergeClients(office, a.id, b.id)).ok).toBe(false);
  });
});

describe("PIPEDA", () => {
  it("export includes the client's data; anonymise scrubs personal data but keeps invoices with a bill-to snapshot", async () => {
    const c = await db.client.create({
      data: {
        displayName: `Pia ${tag}`,
        email: `pia.${tag}@example.com`,
        phone: "+14165550177",
        billingLine1: "1 Private Rd",
        billingCity: "Toronto",
        tags: [tag],
        contacts: {
          create: { firstName: "Pia", email: `pia.${tag}@example.com`, isPrimary: true },
        },
        properties: {
          create: {
            line1: "1 Private Rd",
            city: "Sudbury",
            postalCode: "P3A 1A1",
            fsa: "P3A",
            accessCodeEnc: encrypt("1111", "Property.accessCode"),
          },
        },
      },
    });
    await db.invoice.create({
      data: {
        number: `INV-${tag}-P`,
        clientId: c.id,
        status: "PAID",
        issueDate: new Date(),
        dueDate: new Date(),
        subtotalCents: 10000,
        taxCents: 1300,
        totalCents: 11300,
        amountPaidCents: 11300,
      },
    });
    const data = await collectClientData(c.id);
    expect(data?.client).toMatchObject({ email: `pia.${tag}@example.com` });
    expect(data?.properties[0]?.accessCode).toContain("encrypted");
    expect(JSON.stringify(data)).not.toContain("1111");

    expect(
      (await anonymiseClient(office, c.id, { confirmName: "wrong", reason: "request #1" })).ok,
    ).toBe(false);
    const r = await anonymiseClient(office, c.id, {
      confirmName: `Pia ${tag}`,
      reason: "Deletion request",
    });
    expect(r.ok).toBe(true);
    const after = await db.client.findUniqueOrThrow({
      where: { id: c.id },
      include: { contacts: true, properties: true, invoices: true },
    });
    expect(after).toMatchObject({
      email: null,
      phone: null,
      billingLine1: null,
      status: "CHURNED",
    });
    expect(after.displayName).toMatch(/^Anonymised client #/);
    expect(after.contacts[0]).toMatchObject({ firstName: "Former", email: null });
    expect(after.properties[0]).toMatchObject({
      line1: "Address removed",
      postalCode: "P3A",
      accessCodeEnc: null,
    });
    expect(after.invoices[0]).toMatchObject({
      totalCents: 11300,
      billTo: expect.objectContaining({ name: `Pia ${tag}`, line1: "1 Private Rd" }),
    });
  });

  it("refuses while visits are still booked", async () => {
    const service = await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" } });
    const c = await db.client.create({
      data: {
        displayName: `Busy ${tag}`,
        tags: [tag],
        properties: {
          create: { line1: "2 Busy St", city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
        },
      },
      include: { properties: true },
    });
    await db.job.create({
      data: {
        clientId: c.id,
        propertyId: c.properties[0]!.id,
        serviceId: service.id,
        status: "CONFIRMED",
        serviceDate: new Date("2027-01-05"),
        windowStart: new Date("2027-01-05T14:00:00Z"),
        windowEnd: new Date("2027-01-05T16:00:00Z"),
        estimatedMinutes: 120,
        subtotalCents: 100,
        taxCents: 13,
        totalCents: 113,
        pricingSnapshot: {},
      },
    });
    const r = await anonymiseClient(office, c.id, {
      confirmName: `Busy ${tag}`,
      reason: "Deletion request",
    });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("still booked") });
  });
});

describe("blacklisted clients", () => {
  it("can't book online", async () => {
    const email = `black.${tag}@example.com`;
    const c = await db.client.create({
      data: { displayName: `Black ${tag}`, email, status: "BLACKLISTED", tags: [tag] },
    });
    madeClients.push(c.id);
    const zone = (await zoneFor("P3A 1A1"))!;
    const base = {
      serviceSlug: "regular-cleaning",
      propertyType: "HOUSE" as const,
      sizeBand: "SQFT_1000_1499" as const,
      bedrooms: 2,
      bathrooms: 1,
      frequency: "ONE_TIME" as const,
      postalCode: "P3A 1A1",
    };
    const { quote: q, service } = await quote(base);
    let slot: Date | undefined;
    for (let d = 3; d < 20 && !slot; d++)
      slot = (
        await getSlots({
          zoneId: zone.id,
          date: addDaysYmd(torontoYmd(new Date()), d),
          durationMinutes: q.durationMinutes,
          teamSize: q.teamSize,
          requiredSkill: service.requiredSkill,
        })
      )[0]?.start;
    expect(slot).toBeDefined();
    const r = await reserveBooking({
      key: `bl-${tag}`,
      quote: { ...base, windowStart: slot! },
      details: {
        firstName: "Black",
        lastName: "Listed",
        email,
        phone: "4165550100",
        line1: "3 Nope St",
        city: "Sudbury",
        entryMethod: "HOME",
        agreeTerms: true,
      },
    });
    expect(r).toMatchObject({ ok: false, code: "booking_blocked" });
    expect(await db.job.count({ where: { bookingKey: `bl-${tag}` } })).toBe(0);
  });
});
