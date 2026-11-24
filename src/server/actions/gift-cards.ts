"use server";

/** Public gift card purchase (marketing site). Rate limit, honeypot and Turnstile live in the service. */
import { requestContext } from "@/server/auth/request-context";
import { unsubscribe } from "@/server/services/marketing/consent";
import {
  finalizeGiftCard,
  startGiftCardPurchase,
  type GiftCardPurchaseInput,
} from "@/server/services/marketing/gift-cards";
import { bookingLookupLimiter } from "@/server/services/public-form-limits";
import { textArg, uuidArg } from "@/lib/validation/args";

export async function startGiftCardPurchaseAction(input: GiftCardPurchaseInput) {
  return startGiftCardPurchase(input, await requestContext());
}

/** Called by the browser after Stripe confirms; the webhook does the same (idempotent). */
export async function finalizeGiftCardAction(giftCardId: string) {
  const { ip } = await requestContext();
  if (!(await bookingLookupLimiter().consume(`gift-final|${ip}`)).allowed)
    return { ok: false as const, error: "Too many requests. Please wait a moment." };
  const r = await finalizeGiftCard(uuidArg(giftCardId), {});
  return r.ok ? { ok: true as const } : { ok: false as const, error: r.error };
}

export async function unsubscribeAction(token: string) {
  return unsubscribe(textArg(token, 300), {
    ...(await requestContext()),
    source: "unsubscribe-page",
  });
}
