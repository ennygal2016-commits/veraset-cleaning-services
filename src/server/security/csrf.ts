/**
 * CSRF for route handlers that act on the session cookie (POST/PUT/PATCH/DELETE). Server actions
 * already get Next.js's Origin-vs-Host check; Auth.js has its own CSRF token; webhooks and token
 * links (unsubscribe, pay, signed uploads) don't rely on cookies. Everything else calls this.
 *
 * Rule: the browser must say the request is same-origin — Sec-Fetch-Site "same-origin"/"none", or
 * (older browsers) an Origin header equal to our origin. No cookie-authenticated cross-site writes.
 */
import { env } from "@/env";

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function sameOrigin(req: Request, appUrl = env.NEXT_PUBLIC_APP_URL): boolean {
  if (!UNSAFE.has(req.method.toUpperCase())) return true;
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const allowed = new Set([new URL(appUrl).origin, new URL(req.url).origin]);
  return allowed.has(origin);
}

/** null when allowed, else a 403 to return. */
export function assertSameOrigin(req: Request): Response | null {
  return sameOrigin(req)
    ? null
    : Response.json({ error: "Cross-site request refused" }, { status: 403 });
}
