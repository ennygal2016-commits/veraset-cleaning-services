/**
 * Gift cards: bought online (Stripe PaymentIntent, metadata.kind = "gift_card"), emailed to the
 * recipient with a receipt to the buyer, redeemed by entering the code at checkout (Job.giftCardId;
 * the balance is applied when the visit is invoiced — billing/payments.ts applyJobGiftCards).
 * Without Stripe keys, non-production activates immediately (like cardless booking).
 * finalizeGiftCard is idempotent (browser return, webhook).
 */
import "server-only";

import { randomBytes } from "node:crypto";

import { z } from "zod";

import { env } from "@/env";
import {
  formatGiftCode,
  GIFT_CARD_MAX_CENTS,
  GIFT_CARD_MIN_CENTS,
  normalizeCode,
} from "@/lib/marketing/rules";
import { formatCents } from "@/lib/money";
import { db } from "@/server/db";
import { cardlessBookingAllowed, stripe, stripeConfigured } from "@/server/integrations/stripe";
import { verifyTurnstile } from "@/server/integrations/turnstile";
import { logAudit } from "@/server/services/audit";
import { publicFormLimiter } from "@/server/services/public-form-limits";

type Ctx = { ip?: string | null; userAgent?: string | null };

export const giftCardPurchaseSchema = z.object({
  amountCents: z
    .number()
    .int()
    .min(GIFT_CARD_MIN_CENTS, `The minimum is ${formatCents(GIFT_CARD_MIN_CENTS)}`)
    .max(GIFT_CARD_MAX_CENTS, `The maximum is ${formatCents(GIFT_CARD_MAX_CENTS)}`),
  purchaserName: z.string().trim().min(1, "Enter your name").max(80),
  purchaserEmail: z.email("Enter your email").max(200),
  recipientName: z.string().trim().min(1, "Enter their name").max(80),
  recipientEmail: z.email("Enter their email").max(200),
  message: z.string().trim().max(300).optional().default(""),
  website: z.string().optional().default(""), // honeypot
  turnstileToken: z.string().optional(),
});
export type GiftCardPurchaseInput = z.input<typeof giftCardPurchaseSchema>;

export type PurchaseResult =
  | { ok: true; giftCardId: string; clientSecret: string | null; next: "pay" | "done" }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> };

async function uniqueCode(): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = formatGiftCode(randomBytes(12));
    if (!(await db.giftCard.findUnique({ where: { code }, select: { id: true } }))) return code;
  }
  throw new Error("Could not allocate a gift card code");
}

export async function startGiftCardPurchase(
  raw: GiftCardPurchaseInput,
  ctx: Ctx = {},
): Promise<PurchaseResult> {
  const parsed = giftCardPurchaseSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const d = parsed.data;
  if (d.website) return { ok: false, error: "Something went wrong. Please try again." };
  if (!(await publicFormLimiter().consume(`giftcard|${ctx.ip}`)).allowed)
    return {
      ok: false,
      error: "Too many attempts from your connection. Please try again in an hour.",
    };
  const human = await verifyTurnstile(d.turnstileToken, ctx.ip);
  if (!human.ok) return { ok: false, error: "We couldn't confirm you're human. Please try again." };
  if (!stripeConfigured() && !cardlessBookingAllowed())
    return { ok: false, error: "Online payment is temporarily unavailable. Please call us." };

  const card = await db.giftCard.create({
    data: {
      code: await uniqueCode(),
      initialCents: d.amountCents,
      balanceCents: d.amountCents,
      status: "PENDING",
      purchaserName: d.purchaserName,
      purchaserEmail: d.purchaserEmail.toLowerCase(),
      recipientName: d.recipientName,
      recipientEmail: d.recipientEmail.toLowerCase(),
      message: d.message || null,
    },
  });
  await logAudit({
    actor: null,
    action: "CREATE",
    entity: "GiftCard",
    entityId: card.id,
    after: { amountCents: d.amountCents, status: "PENDING", source: "online" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });

  if (!stripeConfigured()) {
    const r = await finalizeGiftCard(card.id, {});
    return r.ok
      ? { ok: true, giftCardId: card.id, clientSecret: null, next: "done" }
      : { ok: false, error: r.error };
  }
  const intent = await stripe().paymentIntents.create(
    {
      amount: d.amountCents,
      currency: "cad",
      receipt_email: d.purchaserEmail,
      automatic_payment_methods: { enabled: true },
      description: `Gift card for ${d.recipientName}`,
      metadata: { kind: "gift_card", giftCardId: card.id },
    },
    { idempotencyKey: `giftcard-${card.id}` },
  );
  await db.giftCard.update({ where: { id: card.id }, data: { stripePaymentIntentId: intent.id } });
  return { ok: true, giftCardId: card.id, clientSecret: intent.client_secret, next: "pay" };
}

/** PENDING → ACTIVE once paid, then deliver (recipient + buyer). Safe to call repeatedly. */
export async function finalizeGiftCard(
  id: string,
  opts: { paymentIntentId?: string; now?: Date },
): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Gift card not found." };
  const card = await db.giftCard.findUnique({ where: { id } });
  if (!card) return { ok: false, error: "Gift card not found." };
  if (card.status !== "PENDING") return { ok: true, status: card.status };
  if (stripeConfigured()) {
    const piId = card.stripePaymentIntentId ?? opts.paymentIntentId;
    if (
      !piId ||
      (opts.paymentIntentId &&
        card.stripePaymentIntentId &&
        opts.paymentIntentId !== card.stripePaymentIntentId)
    )
      return { ok: false, error: "Payment not found." };
    const pi = await stripe().paymentIntents.retrieve(piId);
    if (pi.status !== "succeeded" || pi.metadata?.giftCardId !== card.id)
      return { ok: false, error: "The payment hasn't gone through yet." };
  }
  const now = opts.now ?? new Date();
  const { count } = await db.giftCard.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "ACTIVE", paidAt: now },
  });
  if (!count) return { ok: true, status: "ACTIVE" };
  await logAudit({
    actor: null,
    action: "UPDATE",
    entity: "GiftCard",
    entityId: id,
    after: { status: "ACTIVE" },
  });
  await deliverGiftCard(id);
  return { ok: true, status: "ACTIVE" };
}

export async function deliverGiftCard(id: string, opts: { resend?: boolean } = {}) {
  const card = await db.giftCard.findUniqueOrThrow({ where: { id } });
  if (card.status !== "ACTIVE" || !card.recipientEmail) return false;
  const { notify } = await import("@/server/services/notify/engine");
  const giftCard = {
    from: card.purchaserName ?? "A friend",
    recipientName: card.recipientName ?? "there",
    recipientEmail: card.recipientEmail,
    amount: formatCents(card.initialCents),
    message: card.message ?? "Enjoy a spotless home!",
    code: card.code,
  };
  const suffix = opts.resend ? `-${Date.now()}` : "";
  await notify(
    "giftcard.delivered",
    { email: card.recipientEmail, name: card.recipientName },
    { giftCard, bookUrl: `${env.NEXT_PUBLIC_APP_URL}/book` },
    { entity: { type: "GiftCard", id }, dedupe: `giftcard-${id}${suffix}` },
  );
  if (card.purchaserEmail && !opts.resend)
    await notify(
      "giftcard.receipt",
      { email: card.purchaserEmail, name: card.purchaserName },
      { recipient: { firstName: card.purchaserName?.split(" ")[0] ?? "there" }, giftCard },
      { entity: { type: "GiftCard", id }, dedupe: `giftcard-receipt-${id}` },
    );
  await db.giftCard.update({ where: { id }, data: { deliveredAt: new Date() } });
  return true;
}

/** Checkout check (booking wizard): never reveals more than validity + balance. */
export async function checkGiftCard(
  raw: string,
  now = new Date(),
): Promise<{ ok: true; id: string; balanceCents: number } | { ok: false; error: string }> {
  const code = normalizeCode(raw);
  if (!/^[A-Z0-9-]{6,40}$/.test(code))
    return { ok: false, error: "Gift card codes look like BN-XXXX-XXXX-XXXX." };
  const card = await db.giftCard.findUnique({ where: { code } });
  if (!card || card.status !== "ACTIVE" || card.balanceCents <= 0)
    return { ok: false, error: "That gift card isn't valid or has no balance left." };
  if (card.expiresAt && card.expiresAt <= now)
    return { ok: false, error: "That gift card has expired." };
  return { ok: true, id: card.id, balanceCents: card.balanceCents };
}

// ─── Office ──────────────────────────────────────────────────────────────────────
export async function listGiftCards(q?: string) {
  const term = q?.trim();
  return db.giftCard.findMany({
    where: term
      ? {
          OR: [
            { code: { contains: term.toUpperCase() } },
            { recipientEmail: { contains: term.toLowerCase() } },
            { purchaserEmail: { contains: term.toLowerCase() } },
            { recipientName: { contains: term, mode: "insensitive" } },
          ],
        }
      : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

export async function issueGiftCard(
  actor: { id: string },
  input: {
    amountCents: number;
    recipientName: string;
    recipientEmail: string;
    message?: string;
    reason: string;
  },
) {
  if (
    !Number.isInteger(input.amountCents) ||
    input.amountCents < 500 ||
    input.amountCents > GIFT_CARD_MAX_CENTS
  )
    return { ok: false as const, error: "Enter an amount between $5 and $1,000." };
  if (!z.email().safeParse(input.recipientEmail).success)
    return { ok: false as const, error: "Enter the recipient's email." };
  if (input.reason.trim().length < 3)
    return { ok: false as const, error: "Give a reason (e.g. goodwill, giveaway)." };
  const card = await db.giftCard.create({
    data: {
      code: await uniqueCode(),
      initialCents: input.amountCents,
      balanceCents: input.amountCents,
      status: "ACTIVE",
      purchaserName: "Brightnest",
      recipientName: input.recipientName.trim() || null,
      recipientEmail: input.recipientEmail.toLowerCase(),
      message: input.message?.trim() || null,
      createdById: actor.id,
      paidAt: new Date(),
    },
  });
  await logAudit({
    actor,
    action: "CREATE",
    entity: "GiftCard",
    entityId: card.id,
    after: { amountCents: input.amountCents, source: "office" },
    reason: input.reason,
  });
  await deliverGiftCard(card.id);
  return { ok: true as const, id: card.id };
}

export async function voidGiftCard(actor: { id: string }, id: string, reason: string) {
  if (reason.trim().length < 3) return { ok: false as const, error: "Give a reason." };
  const { count } = await db.giftCard.updateMany({
    where: { id, status: { in: ["ACTIVE", "PENDING"] } },
    data: { status: "VOID" },
  });
  if (!count) return { ok: false as const, error: "Only active or pending cards can be voided." };
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "GiftCard",
    entityId: id,
    after: { status: "VOID" },
    reason,
  });
  return { ok: true as const };
}
