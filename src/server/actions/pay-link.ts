"use server";

/** Public pay-link actions: the signed token is the authorisation (verified in the service). */
import { z } from "zod";

import { confirmPayLink, payLinkIntent } from "@/server/services/billing/pay-page";

const token = z.string().min(40).max(120);

export async function payLinkIntentAction(t: string) {
  if (!token.safeParse(t).success)
    return { ok: false as const, error: "This payment link isn't valid." };
  return payLinkIntent(t);
}

export async function confirmPayLinkAction(t: string, paymentIntentId: string) {
  if (!token.safeParse(t).success || !z.string().max(80).safeParse(paymentIntentId).success)
    return { ok: false as const, error: "Payment not found." };
  return confirmPayLink(t, paymentIntentId);
}
