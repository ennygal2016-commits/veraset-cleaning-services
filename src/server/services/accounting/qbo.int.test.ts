/**
 * QuickBooks Online sync against the real database with the Intuit API mocked by MSW: customer →
 * invoice (mapped items, HST tax code, discount line) → payment linked to the invoice → refund
 * receipt; QuickBooks errors are stored per record with a retry time, and the retry sweep recovers;
 * an expired access token is refreshed first. Skipped if a real QuickBooks connection exists locally.
 */
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { encrypt } from "@/server/crypto";
import { db } from "@/server/db";
import { deleteBillingFor } from "@/test/billing-cleanup";

vi.mock("@/server/jobs/queues", async (orig) => ({
  ...(await orig<typeof import("@/server/jobs/queues")>()),
  enqueue: vi.fn(async () => ({ id: "x" })),
}));
vi.mock("@/server/integrations/stripe", () => ({
  stripe: () => ({}),
  stripeConfigured: () => false,
  cardlessBookingAllowed: () => true,
}));

const { retryDue, syncOne } = await import("./qbo-sync");
const { queueSync } = await import("./sync-queue");
const { billJob } = await import("@/server/services/billing/invoices");
const { recordManualPayment } = await import("@/server/services/billing/payments");
const { refundPayment } = await import("@/server/services/billing/adjustments");

const API = "https://sandbox-quickbooks.api.intuit.com/v3/company/:realm";
const tag = `qbo${Date.now()}`;
const posted: { kind: string; body: Record<string, unknown> }[] = [];
let failInvoices = 0;
let refreshed = 0;
const server = setupServer(
  http.post("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer", async () => {
    refreshed++;
    return HttpResponse.json({
      access_token: "fresh-token",
      refresh_token: "refresh-2",
      expires_in: 3600,
      x_refresh_token_expires_in: 8_640_000,
    });
  }),
  http.get(`${API}/query`, () => HttpResponse.json({ QueryResponse: {} })),
  http.post(`${API}/:kind`, async ({ request, params }) => {
    const kind = String(params.kind);
    const body = (await request.json()) as Record<string, unknown>;
    if (request.headers.get("authorization") !== "Bearer fresh-token" && kind !== "customer")
      return HttpResponse.json(
        { Fault: { Error: [{ Message: "AuthenticationFailed" }] } },
        { status: 401 },
      );
    if (kind === "invoice" && failInvoices-- > 0)
      return HttpResponse.json(
        {
          Fault: {
            Error: [
              {
                Message: "Invalid Reference Id",
                Detail: "Something you're using isn't available",
                code: "2500",
              },
            ],
            type: "ValidationFault",
          },
        },
        { status: 400 },
      );
    posted.push({ kind, body });
    const name = {
      customer: "Customer",
      invoice: "Invoice",
      payment: "Payment",
      refundreceipt: "RefundReceipt",
      creditmemo: "CreditMemo",
    }[kind]!;
    return HttpResponse.json({ [name]: { Id: `${kind}-${posted.length}`, SyncToken: "0" } });
  }),
);

let skip = false;
let office: { id: string };
let clientId: string | undefined;
let jobId: string | undefined;

beforeAll(async () => {
  const existing = await db.integrationConnection.findUnique({ where: { provider: "QUICKBOOKS" } });
  if (existing) return void (skip = true);
  server.listen();
  office = {
    id: (
      await db.user.findFirstOrThrow({
        where: { roles: { some: { role: { key: "FINANCE" } } } },
        select: { id: true },
      })
    ).id,
  };
  await db.integrationConnection.create({
    data: {
      provider: "QUICKBOOKS",
      realmId: "9130350000000000",
      companyName: tag,
      accessExpiresAt: new Date(Date.now() - 1000), // expired → refreshed on first use
      accessTokenEnc: encrypt("stale-token", "IntegrationConnection.accessToken"),
      refreshTokenEnc: encrypt("refresh-1", "IntegrationConnection.refreshToken"),
      mapping: {
        items: { default: "1", fee: "7" },
        taxCodeId: "13",
        exemptTaxCodeId: "4",
        depositAccountId: "35",
      },
    },
  });
  const service = await db.service.findFirstOrThrow({
    where: { slug: "regular-cleaning" },
    select: { id: true },
  });
  await db.integrationConnection.update({
    where: { provider: "QUICKBOOKS" },
    data: {
      mapping: {
        items: { default: "1", fee: "7", [service.id]: "21" },
        taxCodeId: "13",
        exemptTaxCodeId: "4",
        depositAccountId: "35",
      },
    },
  });
  const c = await db.client.create({
    data: {
      displayName: `Qbo ${tag}`,
      email: `${tag}@example.com`,
      billingLine1: "1 Main St",
      billingCity: "Toronto",
      billingPostalCode: "P3A 1A1",
      properties: {
        create: { line1: "1 Main St", city: "Sudbury", postalCode: "P3A 1A1", fsa: "P3A" },
      },
    },
    include: { properties: true },
  });
  clientId = c.id;
  const start = new Date(Date.now() - 3 * 3_600_000);
  jobId = (
    await db.job.create({
      data: {
        clientId: c.id,
        propertyId: c.properties[0]!.id,
        serviceId: service.id,
        status: "COMPLETED",
        completedAt: new Date(),
        serviceDate: new Date(`${start.toISOString().slice(0, 10)}T00:00:00Z`),
        windowStart: start,
        windowEnd: new Date(start.getTime() + 7_200_000),
        estimatedMinutes: 120,
        subtotalCents: 15000,
        discountCents: 1500,
        taxCents: 1755,
        totalCents: 15255,
        pricingSnapshot: {},
      },
    })
  ).id;
});

afterAll(async () => {
  server.close();
  if (!skip) {
    await deleteBillingFor({ jobIds: [jobId], clientIds: [clientId] });
    if (jobId) await db.job.deleteMany({ where: { id: jobId } });
    if (clientId) {
      await db.syncRecord.deleteMany({ where: { entityId: clientId } });
      await db.property.deleteMany({ where: { clientId } });
      await db.client.deleteMany({ where: { id: clientId } });
    }
    await db.integrationConnection.deleteMany({
      where: { provider: "QUICKBOOKS", companyName: tag },
    });
  }
  await db.$disconnect();
});

describe("QuickBooks Online sync", () => {
  it("pushes customer → invoice → payment → refund, mapped to items and the HST tax code", async (t) => {
    if (skip) return t.skip();
    failInvoices = 1;
    const billed = await billJob(jobId!);
    expect(billed.status).toBe("issued");
    const invoiceId = billed.invoiceId!;
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });

    // First push fails with QuickBooks' own message, stored on the record with a retry time.
    const failed = await syncOne("Invoice", invoiceId);
    expect(failed).toMatchObject({
      status: "FAILED",
      attempts: 1,
      lastError: "Invalid Reference Id: Something you're using isn't available",
    });
    expect(failed.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
    expect(refreshed).toBe(1); // the expired access token was refreshed before the first call

    // The retry sweep (worker "qbo.retry") picks it up once it's due.
    expect(await retryDue(new Date(Date.now() + 2 * 60_000))).toMatchObject({
      tried: 1,
      synced: 1,
    });
    const rec = await db.syncRecord.findUniqueOrThrow({
      where: {
        provider_entity_entityId: {
          provider: "QUICKBOOKS",
          entity: "Invoice",
          entityId: invoiceId,
        },
      },
    });
    expect(rec).toMatchObject({ status: "SYNCED", lastError: null });

    const customer = posted.find((p) => p.kind === "customer")!.body;
    expect(customer).toMatchObject({
      DisplayName: expect.stringContaining(`Qbo ${tag} (#`),
      PrimaryEmailAddr: { Address: `${tag}@example.com` },
      BillAddr: { City: "Toronto", CountrySubDivisionCode: "ON" },
    });
    const invoice = posted.find((p) => p.kind === "invoice")!.body as {
      DocNumber: string;
      GlobalTaxCalculation: string;
      CustomerRef: { value: string };
      Line: Record<string, unknown>[];
    };
    expect(invoice.DocNumber).toBe(inv.number);
    expect(invoice.GlobalTaxCalculation).toBe("TaxExcluded");
    expect(invoice.CustomerRef.value).toMatch(/^customer-/);
    expect(invoice.Line[0]).toMatchObject({
      DetailType: "SalesItemLineDetail",
      Amount: 150,
      SalesItemLineDetail: {
        ItemRef: { value: "21" },
        TaxCodeRef: { value: "13" },
        Qty: 1,
        UnitPrice: 150,
      },
    });
    expect(invoice.Line.at(-1)).toMatchObject({ DetailType: "DiscountLineDetail", Amount: 15 });

    // Payments queue automatically (connection live) and link to the synced invoice.
    expect(
      (
        await recordManualPayment(office, {
          invoiceId,
          method: "INTERAC",
          amountCents: inv.totalCents,
          reference: "ETR-77",
        })
      ).ok,
    ).toBe(true);
    const payment = await db.payment.findFirstOrThrow({ where: { invoiceId } });
    expect(
      await db.syncRecord.findUnique({
        where: {
          provider_entity_entityId: {
            provider: "QUICKBOOKS",
            entity: "Payment",
            entityId: payment.id,
          },
        },
      }),
    ).toMatchObject({ status: "PENDING" });
    expect(await syncOne("Payment", payment.id)).toMatchObject({ status: "SYNCED" });
    expect(posted.find((p) => p.kind === "payment")!.body).toMatchObject({
      TotalAmt: 152.55,
      PaymentRefNum: "ETR-77",
      DepositToAccountRef: { value: "35" },
      Line: [{ Amount: 152.55, LinkedTxn: [{ TxnId: rec.externalId, TxnType: "Invoice" }] }],
    });

    // Refund (with its credit note) → one RefundReceipt; the credit note isn't pushed separately.
    expect(
      (
        await refundPayment(office, {
          paymentId: payment.id,
          amountCents: 2260,
          reason: "Goodwill",
          creditNote: true,
        })
      ).ok,
    ).toBe(true);
    const refund = await db.refund.findFirstOrThrow({ where: { paymentId: payment.id } });
    expect(await syncOne("Refund", refund.id)).toMatchObject({ status: "SYNCED" });
    expect(posted.find((p) => p.kind === "refundreceipt")!.body).toMatchObject({
      DepositToAccountRef: { value: "35" },
      Line: [{ Amount: 20, SalesItemLineDetail: { TaxCodeRef: { value: "13" } } }],
    });
    expect(posted.some((p) => p.kind === "creditmemo")).toBe(false);
  });

  it("without a live connection nothing is queued", async (t) => {
    if (skip) return t.skip();
    await db.integrationConnection.update({
      where: { provider: "QUICKBOOKS" },
      data: { status: "DISCONNECTED" },
    });
    expect(await queueSync("Client", clientId!)).toBe(false);
    await db.integrationConnection.update({
      where: { provider: "QUICKBOOKS" },
      data: { status: "CONNECTED" },
    });
  });
});
