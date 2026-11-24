/** Portal billing: invoices, balance, pay now (PaymentIntent), saved cards (Stripe), auto-pay. */
import "server-only";

import { db } from "@/server/db";
import { stripe, stripeConfigured } from "@/server/integrations/stripe";
import { logAudit } from "@/server/services/audit";
import { ensureStripeCustomer, recordSucceededIntent } from "@/server/services/billing/payments";

import { isUuid } from "./bookings";
import { invoiceWhere, type PortalScope } from "./scope-where";

const OPEN = ["SENT", "PARTIAL", "OVERDUE"] as const;
type Ctx = { ip?: string | null; userAgent?: string | null };

export async function listInvoices(scope: PortalScope) {
  return db.invoice.findMany({
    where: invoiceWhere(scope),
    orderBy: { issueDate: "desc" },
    select: {
      id: true,
      number: true,
      status: true,
      issueDate: true,
      dueDate: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
    },
    take: 100,
  });
}

export async function getInvoice(scope: PortalScope, invoiceId: string) {
  if (!isUuid(invoiceId)) return null;
  return db.invoice.findFirst({
    where: invoiceWhere(scope, { id: invoiceId }),
    include: {
      lines: {
        orderBy: { sortOrder: "asc" },
        include: { job: { select: { number: true, windowStart: true } } },
      },
      payments: {
        where: { status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED", "REFUNDED"] } },
        orderBy: { receivedAt: "asc" },
        select: { id: true, amountCents: true, method: true, receivedAt: true, status: true },
      },
      client: {
        select: {
          displayName: true,
          companyName: true,
          billingLine1: true,
          billingLine2: true,
          billingCity: true,
          billingProvince: true,
          billingPostalCode: true,
          email: true,
        },
      },
    },
  });
}
export type PortalInvoice = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;

export async function billingSummary(scope: PortalScope) {
  if (!scope.canBilling) return null;
  const [open, client] = await Promise.all([
    db.invoice.findMany({
      where: invoiceWhere(scope, { status: { in: [...OPEN] } }),
      select: { totalCents: true, amountPaidCents: true, creditedCents: true, status: true },
    }),
    db.client.findUniqueOrThrow({
      where: { id: scope.clientId },
      select: { autoPay: true, creditBalanceCents: true },
    }),
  ]);
  return {
    dueCents: open.reduce(
      (s, i) => s + Math.max(0, i.totalCents - i.amountPaidCents - i.creditedCents),
      0,
    ),
    overdue: open.some((i) => i.status === "OVERDUE"),
    openCount: open.length,
    autoPay: client.autoPay,
    creditCents: client.creditBalanceCents,
    card: await defaultCard(scope),
  };
}

export type SavedCard = {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  isDefault: boolean;
};

export async function listCards(scope: PortalScope): Promise<SavedCard[]> {
  if (!scope.canBilling || !stripeConfigured()) return [];
  const client = await db.client.findUniqueOrThrow({
    where: { id: scope.clientId },
    select: { stripeCustomerId: true },
  });
  if (!client.stripeCustomerId) return [];
  const [methods, customer] = await Promise.all([
    stripe().paymentMethods.list({ customer: client.stripeCustomerId, type: "card", limit: 20 }),
    stripe().customers.retrieve(client.stripeCustomerId),
  ]);
  const def = "deleted" in customer ? null : customer.invoice_settings.default_payment_method;
  const defId = typeof def === "string" ? def : def?.id;
  return methods.data.map((m) => ({
    id: m.id,
    brand: m.card?.brand ?? "card",
    last4: m.card?.last4 ?? "····",
    expMonth: m.card?.exp_month ?? 0,
    expYear: m.card?.exp_year ?? 0,
    isDefault: m.id === defId,
  }));
}

async function defaultCard(scope: PortalScope): Promise<SavedCard | null> {
  try {
    const cards = await listCards(scope);
    return cards.find((c) => c.isDefault) ?? cards[0] ?? null;
  } catch {
    return null; // Stripe unreachable: the page still renders
  }
}

async function ownsMethod(customerId: string, pmId: string) {
  if (!/^pm_[A-Za-z0-9]+$/.test(pmId)) return false;
  const pm = await stripe().paymentMethods.retrieve(pmId);
  return (typeof pm.customer === "string" ? pm.customer : pm.customer?.id) === customerId;
}

export async function cardSetupIntent(scope: PortalScope) {
  if (!scope.canBilling || !stripeConfigured())
    return { ok: false as const, error: "Card payments aren't available right now." };
  const customer = await ensureStripeCustomer(scope.clientId);
  const intent = await stripe().setupIntents.create({
    customer,
    usage: "off_session",
    automatic_payment_methods: { enabled: true },
    metadata: { clientId: scope.clientId, kind: "portal-card" },
  });
  return { ok: true as const, clientSecret: intent.client_secret! };
}

/** After a SetupIntent succeeds in the browser: make the new card the default. */
export async function setDefaultCard(scope: PortalScope, pmId: string, ctx: Ctx = {}) {
  if (!scope.canBilling || !stripeConfigured())
    return { ok: false as const, error: "Card payments aren't available right now." };
  const customer = await ensureStripeCustomer(scope.clientId);
  if (!(await ownsMethod(customer, pmId))) return { ok: false as const, error: "Card not found." };
  await stripe().customers.update(customer, { invoice_settings: { default_payment_method: pmId } });
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "Client",
    entityId: scope.clientId,
    after: { defaultCard: "changed" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

export async function removeCard(scope: PortalScope, pmId: string, ctx: Ctx = {}) {
  if (!scope.canBilling || !stripeConfigured())
    return { ok: false as const, error: "Card payments aren't available right now." };
  const customer = await ensureStripeCustomer(scope.clientId);
  if (!(await ownsMethod(customer, pmId))) return { ok: false as const, error: "Card not found." };
  await stripe().paymentMethods.detach(pmId);
  const remaining = await listCards(scope);
  if (!remaining.length)
    await db.client.update({ where: { id: scope.clientId }, data: { autoPay: false } });
  await logAudit({
    actor: { id: scope.userId },
    action: "DELETE",
    entity: "PaymentMethod",
    entityId: scope.clientId,
    after: { removed: true, autoPayOff: !remaining.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

export async function setAutoPay(scope: PortalScope, on: boolean, ctx: Ctx = {}) {
  if (!scope.canBilling) return { ok: false as const, error: "You don't have billing access." };
  if (on && stripeConfigured() && !(await defaultCard(scope)))
    return { ok: false as const, error: "Add a card before turning on auto-pay." };
  await db.client.update({ where: { id: scope.clientId }, data: { autoPay: on } });
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "Client",
    entityId: scope.clientId,
    before: { autoPay: !on },
    after: { autoPay: on },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

/** PaymentIntent for the invoice's balance (one per invoice + amount, so retries reuse it). */
export async function invoicePaymentIntent(scope: PortalScope, invoiceId: string) {
  if (!stripeConfigured())
    return {
      ok: false as const,
      error: "Online payment isn't available right now. Please call us.",
    };
  const invoice = await getInvoice(scope, invoiceId);
  if (!invoice) return { ok: false as const, error: "Invoice not found." };
  const due = invoice.totalCents - invoice.amountPaidCents - invoice.creditedCents;
  if (!OPEN.includes(invoice.status as (typeof OPEN)[number]) || due <= 0)
    return { ok: false as const, error: "This invoice is already paid." };
  const customer = await ensureStripeCustomer(scope.clientId);
  const intent = await stripe().paymentIntents.create(
    {
      amount: due,
      currency: "cad",
      customer,
      automatic_payment_methods: { enabled: true },
      description: `Invoice ${invoice.number}`,
      metadata: { invoiceId: invoice.id, clientId: scope.clientId, kind: "invoice" },
    },
    {
      idempotencyKey: `inv-${invoice.id}-${due}-${invoice.amountPaidCents}-${invoice.creditedCents}`,
    },
  );
  await db.payment.upsert({
    where: { processorId: intent.id },
    create: {
      invoiceId: invoice.id,
      clientId: scope.clientId,
      amountCents: due,
      method: "CARD",
      status: "PENDING",
      processor: "stripe",
      processorId: intent.id,
      createdById: scope.userId,
    },
    update: {},
  });
  return { ok: true as const, clientSecret: intent.client_secret!, amountCents: due };
}

/** Browser reports success; we verify with Stripe (the webhook does the same, idempotently). */
export async function confirmInvoicePayment(
  scope: PortalScope,
  invoiceId: string,
  paymentIntentId: string,
) {
  const invoice = await getInvoice(scope, invoiceId);
  if (!invoice || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId))
    return { ok: false as const, error: "Invoice not found." };
  const pi = await stripe().paymentIntents.retrieve(paymentIntentId);
  if (pi.metadata.invoiceId !== invoice.id || pi.metadata.clientId !== scope.clientId)
    return { ok: false as const, error: "Payment not found." };
  if (pi.status !== "succeeded")
    return {
      ok: false as const,
      error:
        pi.status === "processing"
          ? "Your payment is processing."
          : "The payment didn't go through.",
    };
  await recordSucceededIntent(pi, { id: scope.userId });
  return { ok: true as const };
}
