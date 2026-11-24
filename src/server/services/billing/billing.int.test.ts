/**
 * Invoicing against the real database (Phase 14), with Stripe and the queue mocked:
 * completing a job issues INV-NNNN and auto-charges the saved card off-session; 3-D Secure → a
 * REQUIRES_ACTION payment and an authentication link by email; account credit, partial e-Transfer
 * and gift card settle an invoice; refunds with credit notes; commercial monthly drafts; cancellation
 * and lockout fees; dunning at 3/7/14 days on a fake clock (stops when paid).
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { addDaysUtc, ymdOf } from "@/lib/billing/invoice-math";
import { db } from "@/server/db";
import { OUTBOX_DIR } from "@/server/integrations/email";
import { applyTransition } from "@/server/services/jobs/status";
import { torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";
import { deleteBillingFor } from "@/test/billing-cleanup";

const stripeMock = vi.hoisted(() => ({
  paymentIntents: { create: vi.fn(), retrieve: vi.fn() },
  refunds: { create: vi.fn() },
  customers: {
    retrieve: vi.fn(async (id: string) => ({
      id,
      invoice_settings: { default_payment_method: "pm_card_visa" },
    })),
    create: vi.fn(),
  },
  paymentMethods: { list: vi.fn(async () => ({ data: [] })) },
}));
vi.mock("@/server/integrations/stripe", () => ({
  stripe: () => stripeMock,
  stripeConfigured: () => true,
  cardlessBookingAllowed: () => false,
}));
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

const { issueCreditNote, refundPayment, voidInvoice } = await import("./adjustments");
const { remindInvoice } = await import("./dunning");
const { billAfterTransition, billJob, finaliseInvoice } = await import("./invoices");
const { recordManualPayment, redeemGiftCard } = await import("./payments");

const tag = `bill${Date.now()}`;
let office: { id: string };
let serviceId: string;
const clientIds: string[] = [];
const jobIds: string[] = [];
let giftId: string | undefined;

async function makeClient(
  o: {
    autoPay?: boolean;
    consolidated?: boolean;
    credit?: number;
    terms?: number;
    type?: "RESIDENTIAL" | "COMMERCIAL";
  } = {},
) {
  const n = clientIds.length;
  const c = await db.client.create({
    data: {
      displayName: `Bill ${tag} ${n}`,
      type: o.type ?? "RESIDENTIAL",
      email: `client${n}.${tag}@example.com`,
      autoPay: Boolean(o.autoPay),
      stripeCustomerId: o.autoPay ? `cus_${tag}${n}` : null,
      consolidatedBilling: Boolean(o.consolidated),
      paymentTermsDays: o.terms ?? 0,
      creditBalanceCents: o.credit ?? 0,
      contacts: {
        create: {
          firstName: "Pat",
          email: `client${n}.${tag}@example.com`,
          phone: "+14165550199",
          isPrimary: true,
          isBilling: true,
        },
      },
      properties: {
        create: {
          label: tag,
          line1: `${n} ${tag} Ave`,
          city: "Sudbury",
          postalCode: "P3A 1A1",
          fsa: "P3A",
        },
      },
    },
    include: { properties: true },
  });
  clientIds.push(c.id);
  return c;
}

/** A job that has just reached `status` through the state machine (COMPLETED: via IN_PROGRESS). */
async function makeJob(
  client: Awaited<ReturnType<typeof makeClient>>,
  o: { status?: "COMPLETED" | "CANCELLED" | "NO_ACCESS"; fee?: number; daysAgo?: number } = {},
) {
  const ymd = addDaysUtc(torontoYmd(new Date()), -(o.daysAgo ?? 0));
  const start = torontoMinuteToUtc(ymd, 9 * 60);
  const job = await db.job.create({
    data: {
      clientId: client.id,
      propertyId: client.properties[0]!.id,
      serviceId,
      status: o.status === "COMPLETED" || !o.status ? "IN_PROGRESS" : "SCHEDULED",
      serviceDate: new Date(`${ymd}T00:00:00Z`),
      windowStart: start,
      windowEnd: new Date(start.getTime() + 7_200_000),
      estimatedMinutes: 120,
      subtotalCents: 18000,
      surchargeCents: 2000,
      discountCents: 1000,
      taxCents: 2470,
      totalCents: 21470,
      pricingSnapshot: { source: tag },
    },
  });
  jobIds.push(job.id);
  const to = o.status ?? "COMPLETED";
  await db.$transaction((tx) =>
    applyTransition(
      tx,
      job.id,
      to,
      { kind: "system" },
      {
        reason: to === "COMPLETED" ? undefined : "test",
        data: o.fee ? { cancellationFeeCents: o.fee } : undefined,
      },
    ),
  );
  return job;
}

async function outbox(to: string) {
  const files = (await readdir(OUTBOX_DIR).catch(() => [] as string[])).filter((f) =>
    f.endsWith(".json"),
  );
  const out: { to: string; subject?: string; text?: string; body?: string }[] = [];
  for (const f of files) {
    try {
      const m = JSON.parse(await readFile(path.join(OUTBOX_DIR, f), "utf8"));
      if (m.to === to) out.push(m);
    } catch {
      /* attachment files */
    }
  }
  return out;
}

beforeAll(async () => {
  serviceId = (
    await db.service.findFirstOrThrow({ where: { slug: "regular-cleaning" }, select: { id: true } })
  ).id;
  office = {
    id: (
      await db.user.findFirstOrThrow({
        where: { roles: { some: { role: { key: "FINANCE" } } } },
        select: { id: true },
      })
    ).id,
  };
});

afterEach(() => {
  vi.useRealTimers();
  stripeMock.paymentIntents.create.mockReset();
  stripeMock.refunds.create.mockReset();
});

afterAll(async () => {
  if (clientIds.length || jobIds.length) {
    await deleteBillingFor({ jobIds, clientIds });
    await db.job.deleteMany({ where: { id: { in: jobIds } } });
    await db.property.deleteMany({ where: { clientId: { in: clientIds } } });
    await db.contact.deleteMany({ where: { clientId: { in: clientIds } } });
    await db.client.deleteMany({ where: { id: { in: clientIds } } });
  }
  if (giftId) await db.giftCard.deleteMany({ where: { id: giftId } });
  await db.$disconnect();
});

describe("automatic invoicing + auto-pay", () => {
  it("completing a job issues a numbered invoice and charges the saved card off-session", async () => {
    stripeMock.paymentIntents.create.mockImplementation(
      async (p: { amount: number; metadata: Record<string, string> }) => ({
        id: `pi_${tag}ok`,
        status: "succeeded",
        amount: p.amount,
        created: Math.floor(Date.now() / 1000),
        metadata: p.metadata,
      }),
    );
    const client = await makeClient({ autoPay: true });
    const job = await makeJob(client);
    await billAfterTransition(job.id, "COMPLETED");

    const inv = await db.invoice.findFirstOrThrow({
      where: { clientId: client.id },
      include: { lines: true, payments: true },
    });
    expect(inv.number).toMatch(/^INV-\d{4,}$/);
    expect(inv).toMatchObject({
      status: "PAID",
      subtotalCents: 20000,
      discountCents: 1000,
      taxCents: 2470,
      totalCents: 21470,
      amountPaidCents: 21470,
    });
    expect(inv.lines.map((l) => [l.kind, l.totalCents])).toEqual([
      ["SERVICE", 18000],
      ["SERVICE", 2000],
    ]);
    expect(inv.payments).toMatchObject([
      { method: "CARD", status: "SUCCEEDED", processorId: `pi_${tag}ok`, amountCents: 21470 },
    ]);
    const [params, opts] = stripeMock.paymentIntents.create.mock.calls[0]!;
    expect(params).toMatchObject({
      amount: 21470,
      currency: "cad",
      customer: client.stripeCustomerId,
      payment_method: "pm_card_visa",
      off_session: true,
      confirm: true,
    });
    expect(opts).toEqual({ idempotencyKey: `charge-${inv.id}-1` });
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("PAID");
    expect(
      (await outbox(client.email!)).some((m) => m.subject === `Receipt for ${inv.number}`),
    ).toBe(true);

    // Idempotent: billing the same job again changes nothing.
    expect(await billJob(job.id)).toMatchObject({ status: "exists", invoiceId: inv.id });
    expect(stripeMock.paymentIntents.create).toHaveBeenCalledTimes(1);
  });

  it("3-D Secure: the payment waits for the client, who is emailed and texted an authentication link", async () => {
    stripeMock.paymentIntents.create.mockRejectedValue(
      Object.assign(new Error("This payment requires authentication."), {
        type: "StripeCardError",
        code: "authentication_required",
        payment_intent: { id: `pi_${tag}3ds`, status: "requires_payment_method" },
      }),
    );
    const client = await makeClient({ autoPay: true });
    const job = await makeJob(client);
    await billAfterTransition(job.id, "COMPLETED");
    const inv = await db.invoice.findFirstOrThrow({
      where: { clientId: client.id },
      include: { payments: true },
    });
    expect(inv.status).toBe("SENT");
    expect(inv.payments).toMatchObject([
      { status: "REQUIRES_ACTION", processorId: `pi_${tag}3ds` },
    ]);
    const mail = (await outbox(client.email!)).find((m) =>
      m.subject?.startsWith("Please confirm your payment"),
    );
    expect(mail?.text).toMatch(/\/pay\/[0-9a-f-]{36}\.[\w-]{32}/);
    expect(
      (await outbox("+14165550199")).some(
        (m) => m.body?.includes(inv.number) && m.body.includes("/pay/"),
      ),
    ).toBe(true);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("INVOICED");
  });

  it("no auto-pay: the invoice is emailed with a pay link and dunning is scheduled at 3, 7 and 14 days", async () => {
    const client = await makeClient({ terms: 7 });
    const job = await makeJob(client);
    enqueued.length = 0;
    await billAfterTransition(job.id, "COMPLETED");
    const inv = await db.invoice.findFirstOrThrow({ where: { clientId: client.id } });
    expect(inv.status).toBe("SENT");
    expect(ymdOf(inv.dueDate)).toBe(addDaysUtc(torontoYmd(new Date()), 7));
    expect(stripeMock.paymentIntents.create).not.toHaveBeenCalled();
    expect(
      (await outbox(client.email!)).some(
        (m) => m.subject?.startsWith(`Invoice ${inv.number}`) && m.text?.includes("/pay/"),
      ),
    ).toBe(true);
    const dunning = enqueued.filter((e) => e.name === "invoice.dunning");
    expect(dunning.map((d) => d.opts.jobId)).toEqual(
      [1, 2, 3].map((s) => `dunning-${inv.id}-${s}`),
    );
    const days = dunning.map((d) =>
      Math.floor(
        (Date.now() + d.opts.delay!) / 86_400_000 -
          Date.parse(`${ymdOf(inv.dueDate)}T00:00:00Z`) / 86_400_000,
      ),
    );
    expect(days).toEqual([3, 7, 14]);
  });
});

describe("payments, credits and adjustments", () => {
  it("account credit, a partial e-Transfer and a gift card settle the invoice", async () => {
    const client = await makeClient({ credit: 2000 });
    const job = await makeJob(client);
    await billAfterTransition(job.id, "COMPLETED");
    let inv = await db.invoice.findFirstOrThrow({ where: { clientId: client.id } });
    expect(inv).toMatchObject({ status: "PARTIAL", amountPaidCents: 2000 });
    expect(
      (await db.client.findUniqueOrThrow({ where: { id: client.id } })).creditBalanceCents,
    ).toBe(0);

    expect(
      await recordManualPayment(office, {
        invoiceId: inv.id,
        method: "INTERAC",
        amountCents: 99999,
        reference: "x",
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("more than the balance") });
    expect(
      await recordManualPayment(office, {
        invoiceId: inv.id,
        method: "CHEQUE",
        amountCents: 5000,
        reference: "",
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("cheque number") });
    expect(
      (
        await recordManualPayment(office, {
          invoiceId: inv.id,
          method: "INTERAC",
          amountCents: 10000,
          reference: "ETR-555",
        })
      ).ok,
    ).toBe(true);
    inv = await db.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(inv).toMatchObject({ status: "PARTIAL", amountPaidCents: 12000 });

    giftId = (
      await db.giftCard.create({
        data: { code: `GIFT${tag}`.toUpperCase(), initialCents: 20000, balanceCents: 20000 },
      })
    ).id;
    expect(await redeemGiftCard(office, inv.id, `gift${tag}`)).toMatchObject({
      ok: true,
      appliedCents: 9470,
    });
    inv = await db.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(inv).toMatchObject({ status: "PAID", amountPaidCents: 21470 });
    expect((await db.giftCard.findUniqueOrThrow({ where: { id: giftId } })).balanceCents).toBe(
      10530,
    );
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("PAID");
  });

  it("a partial card refund with a credit note keeps the invoice paid; credit notes and void rules", async () => {
    stripeMock.paymentIntents.create.mockImplementation(
      async (p: { amount: number; metadata: Record<string, string> }) => ({
        id: `pi_${tag}rf`,
        status: "succeeded",
        amount: p.amount,
        created: Math.floor(Date.now() / 1000),
        metadata: p.metadata,
      }),
    );
    stripeMock.refunds.create.mockResolvedValue({ id: `re_${tag}`, status: "succeeded" });
    const client = await makeClient({ autoPay: true });
    const job = await makeJob(client);
    await billAfterTransition(job.id, "COMPLETED");
    const inv = await db.invoice.findFirstOrThrow({
      where: { clientId: client.id },
      include: { payments: true },
    });
    expect(await voidInvoice(office, inv.id, "mistake")).toMatchObject({ ok: false });

    expect(
      (
        await refundPayment(office, {
          paymentId: inv.payments[0]!.id,
          amountCents: 2500,
          reason: "Missed the baseboards",
          creditNote: true,
        })
      ).ok,
    ).toBe(true);
    expect(stripeMock.refunds.create.mock.calls[0]![0]).toMatchObject({
      payment_intent: `pi_${tag}rf`,
      amount: 2500,
    });
    const after = await db.invoice.findUniqueOrThrow({
      where: { id: inv.id },
      include: { creditNotes: true, payments: true },
    });
    expect(after).toMatchObject({
      status: "PAID",
      amountPaidCents: 21470 - 2500,
      creditedCents: 2500,
    });
    expect(after.creditNotes[0]).toMatchObject({
      amountCents: 2212,
      taxCents: 288,
      status: "APPLIED",
    });
    expect(after.creditNotes[0]!.number).toMatch(/^CN-\d{4,}$/);
    expect(after.payments[0]!.status).toBe("PARTIALLY_REFUNDED");
    expect(
      await refundPayment(office, {
        paymentId: inv.payments[0]!.id,
        amountCents: 30000,
        reason: "too much",
        creditNote: false,
      }),
    ).toMatchObject({ ok: false });

    // Account credit note → used automatically on the next invoice.
    expect(
      (
        await issueCreditNote(office, {
          clientId: client.id,
          amountCents: 1500,
          reason: "Goodwill",
          target: "account",
        })
      ).ok,
    ).toBe(true);
    expect(
      (await db.client.findUniqueOrThrow({ where: { id: client.id } })).creditBalanceCents,
    ).toBe(1500);
  });

  it("an unpaid invoice can be voided; its visits go back to Completed and aren't re-billed", async () => {
    const client = await makeClient();
    const job = await makeJob(client);
    await billAfterTransition(job.id, "COMPLETED");
    const inv = await db.invoice.findFirstOrThrow({ where: { clientId: client.id } });
    expect((await voidInvoice(office, inv.id, "Billed twice")).ok).toBe(true);
    expect(await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({
      status: "VOID",
    });
    expect(await db.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({
      status: "COMPLETED",
      billable: false,
      invoiceId: null,
    });
    expect(await billJob(job.id)).toMatchObject({ status: "skipped" });
  });
});

describe("commercial monthly invoices and fees", () => {
  it("consolidated clients collect visits on the month's draft, then get one numbered invoice", async () => {
    const client = await makeClient({ consolidated: true, type: "COMMERCIAL", terms: 15 });
    const [a, b] = [await makeJob(client), await makeJob(client)];
    expect(await billJob(a.id)).toMatchObject({ status: "draft" });
    expect(await billJob(b.id)).toMatchObject({ status: "draft" });
    const draft = await db.invoice.findFirstOrThrow({
      where: { clientId: client.id },
      include: { lines: true },
    });
    expect(draft).toMatchObject({
      status: "DRAFT",
      subtotalCents: 40000,
      discountCents: 2000,
      totalCents: 42940,
    });
    expect(new Set(draft.lines.map((l) => l.jobId))).toEqual(new Set([a.id, b.id]));
    expect((await db.job.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("COMPLETED");

    const r = await finaliseInvoice(draft.id);
    expect(r).toMatchObject({ ok: true, number: expect.stringMatching(/^INV-\d{4,}$/) });
    const issued = await db.invoice.findUniqueOrThrow({ where: { id: draft.id } });
    expect(issued.status).toBe("SENT");
    expect(ymdOf(issued.dueDate)).toBe(addDaysUtc(torontoYmd(new Date()), 15));
    expect(
      (await db.job.findMany({ where: { id: { in: [a.id, b.id] } } })).map((j) => j.status),
    ).toEqual(["INVOICED", "INVOICED"]);
  });

  it("late cancellations bill the policy fee; no-access bills the lockout fee", async () => {
    const client = await makeClient();
    const cancelled = await makeJob(client, { status: "CANCELLED", fee: 5000 });
    expect(await billJob(cancelled.id)).toMatchObject({ status: "issued" });
    const lockout = await makeJob(client, { status: "NO_ACCESS" });
    expect(await billJob(lockout.id)).toMatchObject({ status: "issued" });
    const lines = await db.invoiceLine.findMany({
      where: { jobId: { in: [cancelled.id, lockout.id] } },
      include: { invoice: true },
    });
    const lockoutFee =
      (
        ((await db.setting.findUnique({ where: { key: "policy.lockout" } }))?.value ?? {}) as {
          feeCents?: number;
        }
      ).feeCents ?? 0;
    expect(lines.map((l) => [l.kind, l.totalCents, l.invoice.taxCents]).sort()).toEqual(
      [
        ["FEE", 5000, 650],
        ["FEE", lockoutFee, Math.floor((lockoutFee * 1300 + 5000) / 10000)],
      ].sort(),
    );
    expect(lines.find((l) => l.jobId === cancelled.id)!.description).toMatch(
      /^Late cancellation fee/,
    );
  });
});

describe("dunning on a fake clock", () => {
  it("reminds at 3, 7 and 14 days overdue (email + SMS), once each, and stops when paid", async () => {
    const client = await makeClient();
    const job = await makeJob(client);
    await billAfterTransition(job.id, "COMPLETED");
    const inv = await db.invoice.findFirstOrThrow({ where: { clientId: client.id } });
    const due = ymdOf(inv.dueDate);
    const on = (days: number) => vi.setSystemTime(new Date(`${addDaysUtc(due, days)}T15:00:00Z`)); // 10:00 Toronto
    vi.useFakeTimers({ toFake: ["Date"] });
    const log: string[] = [];
    for (const d of [1, 2, 3, 4, 6, 7, 8]) {
      on(d);
      const r = await remindInvoice(inv.id);
      if (r.outcome !== "skipped") log.push(`${d}:${r.step}`);
    }
    expect(log).toEqual(["3:1", "7:2"]);
    const mid = await db.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(mid).toMatchObject({ status: "OVERDUE", reminderCount: 2 });
    const reminders = (await outbox(client.email!)).filter(
      (m) => m.subject?.includes(inv.number) && /overdue|past due/.test(m.subject),
    );
    expect(reminders).toHaveLength(2);
    expect(
      (await outbox("+14165550199")).filter(
        (m) => m.body?.includes(`${inv.number}`) && m.body.includes("overdue"),
      ).length,
    ).toBeGreaterThanOrEqual(2);

    on(10);
    expect(
      (
        await recordManualPayment(office, {
          invoiceId: inv.id,
          method: "INTERAC",
          amountCents: inv.totalCents,
          reference: "ETR-PAID",
        })
      ).ok,
    ).toBe(true);
    on(14);
    expect(await remindInvoice(inv.id)).toEqual({ outcome: "skipped" });
    expect(await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).toMatchObject({
      status: "PAID",
      reminderCount: 2,
    });
  });
});
