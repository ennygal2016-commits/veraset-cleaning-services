import { NextResponse, type NextRequest } from "next/server";

import { stripeConfigured, verifyWebhook } from "@/server/integrations/stripe";
import { stripeEventSchema } from "@/server/integrations/webhook-auth";
import { processStripeEvent } from "@/server/services/stripe-webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe webhook. Signature verified against the raw body (STRIPE_WEBHOOK_SECRET); events are
 * de-duplicated in WebhookEvent. Local testing: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`.
 */
export async function POST(req: NextRequest) {
  if (!stripeConfigured())
    return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
  const raw = await req.text();
  let event;
  try {
    event = verifyWebhook(raw, req.headers.get("stripe-signature"));
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  if (!stripeEventSchema.safeParse(event).success)
    return NextResponse.json({ error: "Unexpected event shape" }, { status: 400 });
  try {
    const outcome = await processStripeEvent(event);
    return NextResponse.json({ received: true, outcome });
  } catch (err) {
    console.error("[stripe-webhook]", event.type, event.id, (err as Error).message);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
