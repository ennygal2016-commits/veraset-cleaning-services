/**
 * Integrations status and test buttons. Secrets stay in env (src/env.ts) and are never returned:
 * the page only sees booleans, a key's mode prefix (sk_test / sk_live) and masked numbers.
 * Non-secret options live in Setting "integrations" (store.ts).
 */
import "server-only";

import { env } from "@/env";
import { googleBusinessConfigured } from "@/server/integrations/google-business";
import { providerConfigured } from "@/server/integrations/email-marketing";
import { qboConfigured } from "@/server/integrations/quickbooks";
import { stripe, stripeConfigured } from "@/server/integrations/stripe";
import { sendEmail } from "@/server/integrations/email";
import { db } from "@/server/db";

export type IntegrationKey = "stripe" | "twilio" | "email" | "google" | "quickbooks" | "mailchimp";
export type Check = { label: string; ok: boolean; detail?: string };
export type IntegrationStatus = {
  key: IntegrationKey;
  name: string;
  purpose: string;
  state: "connected" | "partial" | "off";
  checks: Check[];
  webhooks: { label: string; url: string }[];
  envVars: string[];
  testable: boolean;
  manageHref?: string;
};

const mask = (v?: string | null) => (v ? `•••${v.slice(-4)}` : "—");
const url = (path: string) => new URL(path, env.NEXT_PUBLIC_APP_URL).toString();
const state = (checks: Check[]): IntegrationStatus["state"] =>
  checks.every((c) => c.ok) ? "connected" : checks.some((c) => c.ok) ? "partial" : "off";

export async function integrationStatuses(): Promise<IntegrationStatus[]> {
  const qbo = await db.integrationConnection.findUnique({
    where: { provider: "QUICKBOOKS" },
    select: { status: true, companyName: true, environment: true, lastError: true },
  });
  const stripeKey = env.STRIPE_SECRET_KEY ?? "";
  const stripeChecks: Check[] = [
    {
      label: "Secret key",
      ok: stripeConfigured(),
      detail: stripeKey
        ? stripeKey.startsWith("sk_live") || stripeKey.startsWith("rk_live")
          ? "Live mode"
          : "Test mode"
        : "STRIPE_SECRET_KEY not set",
    },
    { label: "Publishable key", ok: Boolean(env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) },
    { label: "Webhook signing secret", ok: Boolean(env.STRIPE_WEBHOOK_SECRET) },
  ];
  const twilioChecks: Check[] = [
    {
      label: "Account SID and auth token",
      ok: Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN),
      detail: env.TWILIO_ACCOUNT_SID
        ? `Account ${mask(env.TWILIO_ACCOUNT_SID)}`
        : "SMS are written to .outbox/ in development",
    },
    {
      label: "Business number",
      ok: Boolean(env.TWILIO_FROM_NUMBER),
      detail: mask(env.TWILIO_FROM_NUMBER),
    },
  ];
  const emailChecks: Check[] = [
    {
      label: "Provider",
      ok: env.EMAIL_PROVIDER !== "console",
      detail:
        env.EMAIL_PROVIDER === "console"
          ? "Console (.outbox/ files) — development only"
          : env.EMAIL_PROVIDER === "smtp"
            ? `SMTP ${env.SMTP_HOST}:${env.SMTP_PORT}`
            : env.EMAIL_PROVIDER,
    },
    {
      label: "API token",
      ok:
        env.EMAIL_PROVIDER === "postmark"
          ? Boolean(env.POSTMARK_SERVER_TOKEN)
          : env.EMAIL_PROVIDER === "resend"
            ? Boolean(env.RESEND_API_KEY)
            : env.EMAIL_PROVIDER === "smtp",
      detail: env.EMAIL_PROVIDER === "smtp" ? "Not needed for SMTP" : undefined,
    },
    { label: "Inbound + delivery webhooks secret", ok: Boolean(env.POSTMARK_INBOUND_SECRET) },
    { label: "From address", ok: true, detail: env.EMAIL_FROM },
  ];
  const googleChecks: Check[] = [
    {
      label: "Maps browser key (address autocomplete, zone map)",
      ok: Boolean(env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY),
    },
    { label: "Maps server key (travel times)", ok: Boolean(env.GOOGLE_MAPS_SERVER_KEY) },
    { label: "Business Profile (review import)", ok: googleBusinessConfigured() },
  ];
  const qboChecks: Check[] = [
    {
      label: "App credentials",
      ok: qboConfigured(),
      detail: `Environment: ${env.QBO_ENVIRONMENT}`,
    },
    {
      label: "Company connected",
      ok: qbo?.status === "CONNECTED",
      detail: qbo
        ? `${qbo.companyName ?? "Company"} · ${qbo.status.toLowerCase().replace("_", " ")}${qbo.lastError ? ` · ${qbo.lastError}` : ""}`
        : "Not connected",
    },
  ];
  const mcChecks: Check[] = [
    { label: "Mailchimp API key + audience", ok: providerConfigured("MAILCHIMP") },
    { label: "Brevo API key + list (alternative)", ok: providerConfigured("BREVO") },
    { label: "Unsubscribe webhook secret", ok: Boolean(env.MARKETING_WEBHOOK_SECRET) },
  ];
  return [
    {
      key: "stripe",
      name: "Stripe",
      purpose: "Card payments, saved cards, auto-pay, refunds (CAD)",
      checks: stripeChecks,
      state: state(stripeChecks),
      webhooks: [{ label: "Webhook endpoint", url: url("/api/webhooks/stripe") }],
      envVars: ["STRIPE_SECRET_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "STRIPE_WEBHOOK_SECRET"],
      testable: stripeConfigured(),
    },
    {
      key: "twilio",
      name: "Twilio",
      purpose: "SMS, two-way texting and masked calls",
      checks: twilioChecks,
      state: state(twilioChecks),
      webhooks: [
        { label: "Incoming SMS (Messaging webhook)", url: url("/api/webhooks/twilio/sms") },
        { label: "Status callback", url: url("/api/webhooks/twilio/status") },
      ],
      envVars: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"],
      testable: Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN),
    },
    {
      key: "email",
      name: "Email",
      purpose: "Transactional email (Postmark, Resend or SMTP)",
      checks: emailChecks,
      state: state(emailChecks),
      webhooks: [
        { label: "Postmark inbound (support replies)", url: url("/api/webhooks/postmark/inbound") },
        { label: "Postmark delivery / bounce events", url: url("/api/webhooks/postmark/events") },
      ],
      envVars: [
        "EMAIL_PROVIDER",
        "EMAIL_FROM",
        "POSTMARK_SERVER_TOKEN",
        "POSTMARK_INBOUND_SECRET",
        "RESEND_API_KEY",
        "SMTP_HOST",
        "SMTP_PORT",
      ],
      testable: true,
    },
    {
      key: "google",
      name: "Google",
      purpose: "Maps, travel times and Google reviews",
      checks: googleChecks,
      state: state(googleChecks),
      webhooks: [],
      envVars: [
        "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY",
        "GOOGLE_MAPS_SERVER_KEY",
        "GOOGLE_BUSINESS_CLIENT_ID",
        "GOOGLE_BUSINESS_CLIENT_SECRET",
        "GOOGLE_BUSINESS_REFRESH_TOKEN",
        "GOOGLE_BUSINESS_ACCOUNT_ID",
        "GOOGLE_BUSINESS_LOCATION_ID",
      ],
      testable: Boolean(env.GOOGLE_MAPS_SERVER_KEY),
    },
    {
      key: "quickbooks",
      name: "QuickBooks Online",
      purpose: "Invoices, payments and refunds pushed to accounting",
      checks: qboChecks,
      state: state(qboChecks),
      webhooks: [
        { label: "OAuth redirect URI", url: url("/api/integrations/quickbooks/callback") },
      ],
      envVars: ["QBO_CLIENT_ID", "QBO_CLIENT_SECRET", "QBO_ENVIRONMENT"],
      testable: false,
      manageHref: "/admin/settings/accounting",
    },
    {
      key: "mailchimp",
      name: "Mailchimp / Brevo",
      purpose: "Marketing audiences and unsubscribes",
      checks: mcChecks,
      state:
        mcChecks[0]!.ok || mcChecks[1]!.ok ? (mcChecks[2]!.ok ? "connected" : "partial") : "off",
      webhooks: [
        {
          label: "Mailchimp unsubscribe webhook",
          url: `${url("/api/webhooks/marketing/mailchimp")}?secret=<MARKETING_WEBHOOK_SECRET>`,
        },
        {
          label: "Brevo unsubscribe webhook",
          url: `${url("/api/webhooks/marketing/brevo")}?secret=<MARKETING_WEBHOOK_SECRET>`,
        },
      ],
      envVars: [
        "MAILCHIMP_API_KEY",
        "MAILCHIMP_LIST_ID",
        "BREVO_API_KEY",
        "BREVO_LIST_ID",
        "MARKETING_WEBHOOK_SECRET",
      ],
      testable: providerConfigured("MAILCHIMP") || providerConfigured("BREVO"),
    },
  ];
}

const timeout = () => AbortSignal.timeout(8000);
/** Provider errors can echo request details; keep the first line, never the key. */
const clean = (msg: string) =>
  msg
    .split("\n")[0]!
    .replace(/(sk|rk|pk)_(test|live)_[A-Za-z0-9]+/g, "[key]")
    .slice(0, 200);

/** Read-only connectivity checks (no charges, no texts). Email sends one test message to the signed-in user. */
export async function testIntegration(
  key: IntegrationKey,
  me: { email: string },
): Promise<{ ok: boolean; message: string }> {
  try {
    switch (key) {
      case "stripe": {
        if (!stripeConfigured()) return { ok: false, message: "STRIPE_SECRET_KEY isn't set." };
        const acct = await stripe().balance.retrieve();
        return { ok: true, message: `Connected (${acct.livemode ? "live" : "test"} mode).` };
      }
      case "twilio": {
        if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN)
          return { ok: false, message: "Twilio credentials aren't set." };
        const res = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}.json`,
          {
            headers: {
              Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
            },
            signal: timeout(),
          },
        );
        if (!res.ok) return { ok: false, message: `Twilio answered ${res.status}.` };
        const body = (await res.json()) as { status?: string; type?: string };
        return {
          ok: body.status === "active",
          message: `Account ${body.status ?? "unknown"} (${body.type ?? "?"}).`,
        };
      }
      case "email": {
        const r = await sendEmail({
          to: me.email,
          subject: "Brightnest test email",
          tag: "settings-test",
          text: "This is a test from Settings → Integrations. If you can read it, email delivery works.",
          html: '<p style="font-family:Arial,sans-serif">This is a test from Settings → Integrations. If you can read it, email delivery works.</p>',
        });
        return {
          ok: true,
          message: `Sent to ${me.email} via ${env.EMAIL_PROVIDER}${r && "messageId" in r && r.messageId ? ` (id ${String(r.messageId).slice(0, 24)})` : ""}.`,
        };
      }
      case "google": {
        if (!env.GOOGLE_MAPS_SERVER_KEY)
          return { ok: false, message: "GOOGLE_MAPS_SERVER_KEY isn't set." };
        const res = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent("P3E 2C5, Sudbury")}&region=ca&key=${env.GOOGLE_MAPS_SERVER_KEY}`,
          { signal: timeout() },
        );
        const body = (await res.json()) as { status?: string; error_message?: string };
        return {
          ok: body.status === "OK",
          message:
            body.status === "OK"
              ? "Geocoding works."
              : `Google answered ${body.status}${body.error_message ? `: ${clean(body.error_message)}` : ""}.`,
        };
      }
      case "mailchimp": {
        if (providerConfigured("MAILCHIMP")) {
          const dc = env.MAILCHIMP_API_KEY!.split("-")[1] ?? "us1";
          const res = await fetch(
            `https://${dc}.api.mailchimp.com/3.0/lists/${env.MAILCHIMP_LIST_ID}`,
            {
              headers: {
                Authorization: `Basic ${Buffer.from(`any:${env.MAILCHIMP_API_KEY}`).toString("base64")}`,
              },
              signal: timeout(),
            },
          );
          return res.ok
            ? { ok: true, message: "Mailchimp audience found." }
            : { ok: false, message: `Mailchimp answered ${res.status}.` };
        }
        if (providerConfigured("BREVO")) {
          const res = await fetch("https://api.brevo.com/v3/account", {
            headers: { "api-key": env.BREVO_API_KEY!, accept: "application/json" },
            signal: timeout(),
          });
          return res.ok
            ? { ok: true, message: "Brevo account reachable." }
            : { ok: false, message: `Brevo answered ${res.status}.` };
        }
        return { ok: false, message: "No marketing provider configured." };
      }
      case "quickbooks":
        return { ok: false, message: "Use Settings → Accounting to connect and sync QuickBooks." };
    }
  } catch (err) {
    return { ok: false, message: clean((err as Error).message) };
  }
}
