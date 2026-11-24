/**
 * Phase 14 "done when", against the real services (opt-in):
 *   BILLING_LIVE=1 pnpm test:int src/server/services/billing/live.int.test.ts
 * Needs STRIPE_SECRET_KEY=sk_test_… in .env. If QuickBooks is connected (Settings → Accounting,
 * sandbox company), the invoice is also pushed and read back from the QuickBooks sandbox.
 * Stripe test-mode objects are left in the test account; local rows are cleaned up.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/server/db";
import { stripe } from "@/server/integrations/stripe";
import { applyTransition } from "@/server/services/jobs/status";
import { torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";
import { deleteBillingFor } from "@/test/billing-cleanup";

import { billAfterTransition } from "./invoices";

const live =
  process.env.BILLING_LIVE === "1" && (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_");
const tag = `live${Date.now()}`;
const clientIds: string[] = [];
const jobIds: string[] = [];

async function completedJobFor(card: "pm_card_visa" | "pm_card_authenticationRequired") {
  const service = await db.service.findFirstOrThrow({
    where: { slug: "regular-cleaning" },
    select: { id: true },
  });
  const client = await db.client.create({
    data: {
      displayName: `Live ${tag} ${clientIds.length}`,
      email: `${tag}.${clientIds.length}@example.com`,
      autoPay: true,
      contacts: {
        create: {
          firstName: "Live",
          email: `${tag}.${clientIds.length}@example.com`,
          isPrimary: true,
          isBilling: true,
        },
      },
      properties: {
        create: { line1: "1 Live St", city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
      },
    },
    include: { properties: true },
  });
  clientIds.push(client.id);
  const customer = await stripe().customers.create({
    email: client.email!,
    name: client.displayName,
    metadata: { clientId: client.id, test: tag },
  });
  const pm = await stripe().paymentMethods.attach(card, { customer: customer.id });
  await stripe().customers.update(customer.id, {
    invoice_settings: { default_payment_method: pm.id },
  });
  await db.client.update({ where: { id: client.id }, data: { stripeCustomerId: customer.id } });
  const ymd = torontoYmd(new Date());
  const start = torontoMinuteToUtc(ymd, 9 * 60);
  const job = await db.job.create({
    data: {
      clientId: client.id,
      propertyId: client.properties[0]!.id,
      serviceId: service.id,
      status: "IN_PROGRESS",
      serviceDate: new Date(`${ymd}T00:00:00Z`),
      windowStart: start,
      windowEnd: new Date(start.getTime() + 7_200_000),
      estimatedMinutes: 120,
      subtotalCents: 16000,
      taxCents: 2080,
      totalCents: 18080,
      pricingSnapshot: { source: tag },
    },
  });
  jobIds.push(job.id);
  await db.$transaction((tx) => applyTransition(tx, job.id, "COMPLETED", { kind: "system" }));
  await billAfterTransition(job.id, "COMPLETED");
  return { client, job };
}

beforeAll(() => {
  if (!live)
    console.info("[live billing] skipped: set BILLING_LIVE=1 with a Stripe test key (sk_test_…)");
});

afterAll(async () => {
  if (jobIds.length || clientIds.length) {
    await deleteBillingFor({ jobIds, clientIds });
    await db.job.deleteMany({ where: { id: { in: jobIds } } });
    await db.property.deleteMany({ where: { clientId: { in: clientIds } } });
    await db.contact.deleteMany({ where: { clientId: { in: clientIds } } });
    await db.client.deleteMany({ where: { id: { in: clientIds } } });
  }
  await db.$disconnect();
});

describe.skipIf(!live)("live: Stripe test mode + QuickBooks sandbox", () => {
  it("completing a job creates the invoice and auto-charges it in Stripe test mode", async () => {
    const { client, job } = await completedJobFor("pm_card_visa");
    const inv = await db.invoice.findFirstOrThrow({
      where: { clientId: client.id },
      include: { payments: true },
    });
    expect(inv.status).toBe("PAID");
    const pi = await stripe().paymentIntents.retrieve(inv.payments[0]!.processorId!);
    expect(pi).toMatchObject({
      status: "succeeded",
      amount: 18080,
      currency: "cad",
      metadata: { invoiceId: inv.id },
    });
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("PAID");

    const conn = await db.integrationConnection.findUnique({ where: { provider: "QUICKBOOKS" } });
    if (conn?.status === "CONNECTED") {
      const { syncOne } = await import("@/server/services/accounting/qbo-sync");
      const { qbo } = await import("@/server/services/accounting/qbo-connection");
      const rec = await syncOne("Invoice", inv.id);
      expect(rec, rec.lastError ?? "").toMatchObject({ status: "SYNCED" });
      const remote = await qbo<{ Invoice: { DocNumber: string; TotalAmt: number } }>(
        "GET",
        `invoice/${rec.externalId}`,
      );
      expect(remote.Invoice).toMatchObject({ DocNumber: inv.number, TotalAmt: 180.8 });
    } else {
      console.info(
        "[live billing] QuickBooks not connected: connect a sandbox company in Settings → Accounting to check the sync",
      );
    }
  }, 60_000);

  it("a card that needs 3-D Secure leaves the invoice open and the payment waiting for authentication", async () => {
    const { client } = await completedJobFor("pm_card_authenticationRequired");
    const inv = await db.invoice.findFirstOrThrow({
      where: { clientId: client.id },
      include: { payments: true },
    });
    expect(inv.status).toBe("SENT");
    expect(inv.payments[0]).toMatchObject({ status: "REQUIRES_ACTION" });
  }, 60_000);
});
