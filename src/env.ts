import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

import { residencyProblems } from "./lib/security/residency";

/**
 * Single source of truth for environment variables.
 * Never read process.env directly elsewhere — import { env } from "@/env".
 * Set SKIP_ENV_VALIDATION=1 to bypass validation (CI lint/typecheck, Docker builds).
 */

const optional = z.string().min(1).optional();

/** 32-byte key, base64 encoded (generate: `openssl rand -base64 32`). */
const encryptionKey = z.string().refine((v) => Buffer.from(v, "base64").length === 32, {
  message: "ENCRYPTION_KEY must be 32 bytes, base64-encoded",
});

export const env = createEnv({
  server: {
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

    // Core infrastructure
    DATABASE_URL: z.url(),
    /** Optional: without it queues are skipped (no worker) and rate limits stay in memory. */
    REDIS_URL: z.url().optional(),
    // Deployment marker + declared data regions (Canadian residency, src/lib/security/residency.ts)
    DEPLOY_ENV: z.enum(["local", "staging", "production"]).default("local"),
    /** Set by Vercel ("1"). Its file system is read-only except the temp folder. */
    VERCEL: optional,
    DATABASE_REGION: optional,
    REDIS_REGION: optional,

    // Auth.js (NextAuth v5)
    AUTH_SECRET: z.string().min(32),
    AUTH_URL: z.url().optional(),
    AUTH_TRUST_HOST: z.enum(["true", "false"]).optional(),

    // Field-level encryption (AES-256-GCM)
    ENCRYPTION_KEY: encryptionKey,

    // Stripe (CAD)
    STRIPE_SECRET_KEY: optional,
    STRIPE_WEBHOOK_SECRET: optional,

    // Email: "console" (dev: logs + .outbox/), "smtp" (Mailpit), "postmark" or "resend"
    EMAIL_PROVIDER: z.enum(["console", "smtp", "postmark", "resend"]).default("smtp"),
    EMAIL_FROM: z
      .string()
      .min(3)
      .default("Veraset Cleaning Services <verasetcleaningservices@gmail.com>"),
    SMTP_HOST: z.string().default("localhost"),
    SMTP_PORT: z.coerce.number().int().default(1025),
    POSTMARK_SERVER_TOKEN: optional,
    /** Inbox address clients reply to (Postmark inbound forwards it to /api/webhooks/postmark/inbound) */
    SUPPORT_EMAIL: z.string().default("support@brightnest.local"),
    /** Basic-auth password in the Postmark inbound webhook URL (https://inbound:SECRET@host/api/webhooks/postmark/inbound) */
    POSTMARK_INBOUND_SECRET: optional,
    RESEND_API_KEY: optional,

    // SMS (Twilio)
    TWILIO_ACCOUNT_SID: optional,
    TWILIO_AUTH_TOKEN: optional,
    TWILIO_FROM_NUMBER: optional,

    // Files (S3, ca-central-1)
    AWS_REGION: z.string().default("ca-central-1"),
    AWS_ACCESS_KEY_ID: optional,
    AWS_SECRET_ACCESS_KEY: optional,
    S3_BUCKET: optional,

    // Web Push (staff app). Generate with: pnpm dlx web-push generate-vapid-keys
    VAPID_PRIVATE_KEY: optional,
    VAPID_SUBJECT: z.string().default("mailto:verasetcleaningservices@gmail.com"),

    // QuickBooks Online (OAuth 2.0 app from developer.intuit.com). Redirect URI = {APP_URL}/api/integrations/quickbooks/callback
    QBO_CLIENT_ID: optional,
    QBO_CLIENT_SECRET: optional,
    QBO_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),

    // Google Business Profile (read-only review import). OAuth client + a refresh token with the business.manage scope
    GOOGLE_BUSINESS_CLIENT_ID: optional,
    GOOGLE_BUSINESS_CLIENT_SECRET: optional,
    GOOGLE_BUSINESS_REFRESH_TOKEN: optional,
    GOOGLE_BUSINESS_ACCOUNT_ID: optional,
    GOOGLE_BUSINESS_LOCATION_ID: optional,

    // Email marketing audience sync (optional; campaigns can also send through EMAIL_PROVIDER)
    MAILCHIMP_API_KEY: optional,
    MAILCHIMP_LIST_ID: optional,
    BREVO_API_KEY: optional,
    BREVO_LIST_ID: optional,
    /** Shared secret in the Mailchimp/Brevo unsubscribe webhook URL (?secret=…) */
    MARKETING_WEBHOOK_SECRET: optional,
    /** CASL: the sender's mailing address in every campaign footer */
    BUSINESS_MAILING_ADDRESS: z
      .string()
      .default("Veraset Cleaning Services, Sudbury, ON P3B 2Z3, Canada"),

    // Maps, spam protection, monitoring
    GOOGLE_MAPS_SERVER_KEY: optional,
    TURNSTILE_SECRET_KEY: optional,
    SENTRY_DSN: optional,
    SENTRY_ENVIRONMENT: optional,
    SENTRY_RELEASE: optional,
  },
  client: {
    NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: optional,
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: optional,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: optional,
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: optional,
    // Analytics — loaded only after cookie consent
    NEXT_PUBLIC_GTM_ID: optional,
    NEXT_PUBLIC_GA_MEASUREMENT_ID: optional,
  },
  experimental__runtimeEnv: {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    NEXT_PUBLIC_GTM_ID: process.env.NEXT_PUBLIC_GTM_ID,
    NEXT_PUBLIC_GA_MEASUREMENT_ID: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
  },
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  emptyStringAsUndefined: true,
});

// Production deployments must keep data in Canada (PIPEDA commitment in the privacy policy).
if (!process.env.SKIP_ENV_VALIDATION && typeof window === "undefined") {
  const problems = residencyProblems(env);
  if (problems.length) throw new Error(`Data residency check failed: ${problems.join("; ")}`);
}
