/**
 * Stripe (CAD). Card on file via SetupIntents; optional deposit PaymentIntent; webhooks verified
 * with STRIPE_WEBHOOK_SECRET. Without keys, local development books without a card (see booking.ts);
 * production refuses to take bookings rather than silently skipping payment.
 */
import "server-only";

import Stripe from "stripe";

import { env } from "@/env";

let client: Stripe | null = null;

export function stripeConfigured(): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
}

/** Dev/test convenience only: book without Stripe when no keys are configured. */
export function cardlessBookingAllowed(): boolean {
  return !stripeConfigured() && env.NODE_ENV !== "production";
}

export function stripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY is not set");
  client ??= new Stripe(env.STRIPE_SECRET_KEY, {
    appInfo: { name: "Brightnest" },
    maxNetworkRetries: 2,
    timeout: 20_000,
  });
  return client;
}

export function verifyWebhook(rawBody: string, signature: string | null): Stripe.Event {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  if (!signature) throw new Error("Missing Stripe-Signature header");
  return stripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
}

export type { Stripe };
