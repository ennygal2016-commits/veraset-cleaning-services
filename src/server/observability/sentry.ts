/**
 * Error reporting (server + worker). Off unless SENTRY_DSN is set. No default PII, no request
 * bodies, no performance tracing; every event passes through scrubEvent (src/lib/security/scrub.ts).
 * Data residency: events are scrubbed before they leave the server; use a self-hosted Sentry in
 * ca-central-1 if error data must stay in Canada too.
 *
 * @sentry/node is loaded at runtime with a webpack-ignored import: Next.js also compiles
 * instrumentation.ts for the edge runtime, which can't bundle its Node-only dependencies.
 */
import { env } from "@/env";
import { scrubEvent, scrubText } from "@/lib/security/scrub";

type SentryModule = typeof import("@sentry/node");
let sentry: SentryModule | null = null;

export async function initSentry(service: "web" | "worker"): Promise<boolean> {
  const dsn = env.SENTRY_DSN;
  if (sentry || !dsn) return Boolean(sentry);
  const mod = (await import(/* webpackIgnore: true */ "@sentry/node")) as SentryModule;
  mod.init({
    dsn,
    environment: env.SENTRY_ENVIRONMENT ?? env.DEPLOY_ENV,
    release: env.SENTRY_RELEASE,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    maxBreadcrumbs: 30,
    initialScope: { tags: { service } },
    beforeSend: (event) => scrubEvent(event as Parameters<typeof scrubEvent>[0]) as typeof event,
    beforeBreadcrumb: (b) =>
      b.category === "console" || b.category === "http"
        ? { ...b, message: b.message ? scrubText(b.message) : b.message, data: undefined }
        : b,
  });
  sentry = mod;
  return true;
}

/** Report an error with non-identifying context only (ids, routes, job names). */
export function captureError(
  err: unknown,
  context: Record<string, string | number | null | undefined> = {},
): void {
  const s = sentry;
  if (!s) return;
  s.withScope((scope) => {
    for (const [k, v] of Object.entries(context))
      if (v !== undefined && v !== null) scope.setTag(k, String(v));
    s.captureException(err);
  });
}
