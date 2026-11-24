/**
 * The login-free pay page (/pay/{token}): invoice summary, pay the balance with the Payment Element,
 * or — when an off-session charge needed 3-D Secure — confirm that PaymentIntent with the saved card.
 * Every entry point verifies the signed token first; nothing else about the account is exposed.
 */
import "server-only";

import { balanceOf, isOpen } from "@/lib/billing/invoice-math";
import { db } from "@/server/db";
import { stripe, stripeConfigured } from "@/server/integrations/stripe";

import { verifyPayToken } from "./pay-link";
import { ensureStripeCustomer, recordSucceededIntent } from "./payments";

type Err = { ok: false; error: string };

export async function payPageData(token: string) {
  const id = verifyPayToken(token);
  if (!id) return null;
  const inv = await db.invoice.findFirst({
    where: { id, deletedAt: null, status: { not: "DRAFT" } },
    select: {
      id: true,
      number: true,
      status: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
      dueDate: true,
      issueDate: true,
      lines: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, description: true, totalCents: true },
      },
      subtotalCents: true,
      discountCents: true,
      taxCents: true,
      taxRateBps: true,
      client: { select: { displayName: true, companyName: true } },
      payments: {
        where: { status: "REQUIRES_ACTION", processor: "stripe" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { processorId: true },
      },
    },
  });
  if (!inv) return null;
  const company = ((await db.setting.findUnique({ where: { key: "company.profile" } }))?.value ??
    {}) as { name?: string; phone?: string; email?: string };
  let pendingAuth: { clientSecret: string; paymentMethodId: string; card: string | null } | null =
    null;
  if (isOpen(inv.status) && inv.payments[0]?.processorId && stripeConfigured()) {
    try {
      const pi = await stripe().paymentIntents.retrieve(inv.payments[0].processorId, {
        expand: ["payment_method"],
      });
      const pm =
        pi.payment_method && typeof pi.payment_method === "object"
          ? pi.payment_method
          : pi.last_payment_error?.payment_method;
      if (
        pi.metadata.invoiceId === inv.id &&
        ["requires_action", "requires_payment_method", "requires_confirmation"].includes(
          pi.status,
        ) &&
        pm &&
        pi.client_secret
      ) {
        pendingAuth = {
          clientSecret: pi.client_secret,
          paymentMethodId: pm.id,
          card: pm.card ? `${pm.card.brand} ending ${pm.card.last4}` : null,
        };
      }
    } catch {
      /* fall back to a fresh payment */
    }
  }
  return {
    token,
    invoice: {
      number: inv.number,
      status: inv.status,
      totalCents: inv.totalCents,
      subtotalCents: inv.subtotalCents,
      discountCents: inv.discountCents,
      taxCents: inv.taxCents,
      taxRateBps: inv.taxRateBps,
      balanceCents: isOpen(inv.status) ? balanceOf(inv) : 0,
      dueDate: inv.dueDate,
      issueDate: inv.issueDate,
      lines: inv.lines,
    },
    billedTo: inv.client.companyName ?? inv.client.displayName,
    company: {
      name: company.name ?? "Veraset Cleaning Services",
      phone: company.phone ?? null,
      email: company.email ?? null,
    },
    pendingAuth,
    online: stripeConfigured(),
  };
}
export type PayPageData = NonNullable<Awaited<ReturnType<typeof payPageData>>>;

/** PaymentIntent for the current balance (reused while the balance is unchanged). */
export async function payLinkIntent(
  token: string,
): Promise<{ ok: true; clientSecret: string; amountCents: number } | Err> {
  const id = verifyPayToken(token);
  if (!id) return { ok: false, error: "This payment link isn't valid." };
  if (!stripeConfigured())
    return { ok: false, error: "Online payment isn't available right now. Please call us." };
  const inv = await db.invoice.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      number: true,
      clientId: true,
      status: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
    },
  });
  if (!inv || !isOpen(inv.status) || balanceOf(inv) <= 0)
    return { ok: false, error: "This invoice is already paid." };
  const due = balanceOf(inv);
  const customer = await ensureStripeCustomer(inv.clientId);
  const intent = await stripe().paymentIntents.create(
    {
      amount: due,
      currency: "cad",
      customer,
      automatic_payment_methods: { enabled: true },
      setup_future_usage: "off_session",
      description: `Invoice ${inv.number}`,
      metadata: { invoiceId: inv.id, clientId: inv.clientId, kind: "invoice", via: "pay-link" },
    },
    { idempotencyKey: `paylink-${inv.id}-${due}-${inv.amountPaidCents}-${inv.creditedCents}` },
  );
  await db.payment.upsert({
    where: { processorId: intent.id },
    create: {
      invoiceId: inv.id,
      clientId: inv.clientId,
      amountCents: due,
      method: "CARD",
      status: "PENDING",
      processor: "stripe",
      processorId: intent.id,
    },
    update: {},
  });
  return { ok: true, clientSecret: intent.client_secret!, amountCents: due };
}

/** After the browser confirms: verify with Stripe (the webhook does the same, idempotently). */
export async function confirmPayLink(
  token: string,
  paymentIntentId: string,
): Promise<{ ok: true } | Err> {
  const id = verifyPayToken(token);
  if (!id || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId))
    return { ok: false, error: "Payment not found." };
  const pi = await stripe().paymentIntents.retrieve(paymentIntentId);
  if (pi.metadata.invoiceId !== id) return { ok: false, error: "Payment not found." };
  if (pi.status !== "succeeded")
    return {
      ok: false,
      error:
        pi.status === "processing"
          ? "Your payment is processing. We'll email a receipt."
          : "The payment didn't go through.",
    };
  await recordSucceededIntent(pi, "system");
  return { ok: true };
}
