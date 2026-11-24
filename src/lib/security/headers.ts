/**
 * Security headers (pure, tested). Two CSPs:
 *
 *  - nonce:  the signed-in apps and auth pages (/admin, /account, /staff, /login, password pages,
 *            pay links, unsubscribe). Rendered per request, so Next.js stamps its scripts with the
 *            nonce; 'strict-dynamic' lets those scripts load Stripe/Maps. No 'unsafe-inline' scripts.
 *  - static: the public marketing site, which is statically generated + ISR (Lighthouse budget)
 *            and therefore can't carry a per-request nonce. Scripts are limited to our origin and
 *            named third parties; inline scripts are allowed (Next's RSC payload + the consent
 *            preflight). These pages hold no session-bound data. See docs/security.md.
 *
 * Everything else (HSTS, frame, referrer, permissions, nosniff, COOP) is the same everywhere.
 */
export type CspMode = "nonce" | "static" | "api";

/** Paths rendered per request (nonce CSP). */
export const NONCE_PATHS =
  /^\/(admin|account|staff|login|forgot-password|reset-password|pay|unsubscribe|dev)(\/|$)/;

const S3 = "https://*.s3.ca-central-1.amazonaws.com https://*.s3.amazonaws.com";
const STRIPE = "https://js.stripe.com https://*.stripe.com";
const GOOGLE_SCRIPTS = "https://maps.googleapis.com https://www.googletagmanager.com";
const TURNSTILE = "https://challenges.cloudflare.com";

export function buildCsp(mode: CspMode, opts: { nonce?: string; dev?: boolean } = {}): string {
  if (mode === "api") return "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
  const dev = opts.dev ?? false;
  const script =
    mode === "nonce"
      ? `'self' 'nonce-${opts.nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`
      : `'self' 'unsafe-inline' ${GOOGLE_SCRIPTS} ${TURNSTILE} ${STRIPE}${dev ? " 'unsafe-eval'" : ""}`;
  const d: Record<string, string> = {
    "default-src": "'self'",
    "script-src": script,
    // Inline style attributes (React, Recharts, Radix positioning) — styles can't run code.
    "style-src": "'self' 'unsafe-inline'",
    "img-src": `'self' data: blob: ${S3} https://maps.gstatic.com https://*.googleapis.com https://*.google-analytics.com https://www.googletagmanager.com https://*.stripe.com`,
    "font-src": "'self' data:",
    "connect-src": `'self' ${S3} https://api.stripe.com https://maps.googleapis.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com${dev ? " ws: wss:" : ""}`,
    "frame-src": `${STRIPE} ${TURNSTILE} https://www.googletagmanager.com`,
    "worker-src": "'self' blob:",
    "manifest-src": "'self'",
    "media-src": "'self' blob:",
    "object-src": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
    "frame-ancestors": "'none'",
  };
  const parts = Object.entries(d).map(([k, v]) => `${k} ${v}`);
  if (!dev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

/** Headers sent on every response (next.config headers()). HSTS only when served over HTTPS in production. */
export function staticSecurityHeaders(prod: boolean): { key: string; value: string }[] {
  return [
    ...(prod
      ? [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ]
      : []),
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Geolocation for staff check-in; camera via file inputs needs no grant; payment for Stripe.
    {
      key: "Permissions-Policy",
      value:
        'camera=(), microphone=(), geolocation=(self), payment=(self "https://js.stripe.com"), usb=(), interest-cohort=(), browsing-topics=()',
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    { key: "X-DNS-Prefetch-Control", value: "on" },
  ];
}

/** 128-bit random nonce, base64 (Edge/Node Web Crypto). */
export function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
