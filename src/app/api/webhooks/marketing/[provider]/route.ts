import { NextResponse } from "next/server";
import { z } from "zod";

import { env } from "@/env";
import { brevoEventSchema, secretMatches } from "@/server/integrations/webhook-auth";
import { setMarketingEmailConsent } from "@/server/services/marketing/consent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Unsubscribes made inside Mailchimp or Brevo flow back here so our consent stays the source of truth.
 * URL: /api/webhooks/marketing/{mailchimp|brevo}?secret=MARKETING_WEBHOOK_SECRET
 * Mailchimp: form-encoded type=unsubscribe&data[email]=… (it also GETs the URL once to validate it).
 * Brevo: JSON { event: "unsubscribed", email }.
 */
export async function GET() {
  return NextResponse.json({ ok: true });
}

export async function POST(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const provider = (await params).provider;
  if (!["mailchimp", "brevo"].includes(provider))
    return NextResponse.json({ error: "Unknown provider" }, { status: 404 });
  if (!secretMatches(new URL(req.url).searchParams.get("secret"), env.MARKETING_WEBHOOK_SECRET))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  let email: string | null = null;
  if (provider === "mailchimp") {
    const form = await req.formData().catch(() => null);
    if (form?.get("type") === "unsubscribe" || form?.get("type") === "cleaned")
      email = z.email().max(320).safeParse(form.get("data[email]")).data ?? null;
  } else {
    const parsed = brevoEventSchema.safeParse(await req.json().catch(() => ({})));
    const body = parsed.success ? parsed.data : {};
    if (body.event === "unsubscribed" || body.event === "hard_bounce" || body.event === "spam")
      email = body.email ?? null;
  }
  if (email && /^[^\s@]+@[^\s@]+$/.test(email))
    await setMarketingEmailConsent({
      email,
      granted: false,
      source: `${provider}-webhook`,
      wording: `Unsubscribed in ${provider === "mailchimp" ? "Mailchimp" : "Brevo"}`,
    });
  return NextResponse.json({ received: true });
}
