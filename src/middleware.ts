/**
 * Route protection for /admin, /account and /staff (+ the 2FA step).
 * Runs on the Node.js runtime so it can read the database session directly.
 *
 * - no / invalid session        → /login?callbackUrl=…
 * - admin idle > 30 min          → session deleted, audited, /login?reason=timeout
 * - 2FA required but not done    → /login/2fa (or /login/2fa/setup)
 * - signed in, wrong area        → 403 (rewritten to /access-denied), audited
 * Pages also call requirePermission() — middleware is the first line, not the only one.
 *
 * Every page response also gets its Content-Security-Policy here (src/lib/security/headers.ts):
 * a per-request nonce for the signed-in apps and auth pages, the allowlist policy for the
 * statically generated marketing site. Other security headers come from next.config.ts.
 */
import { NextResponse, type NextRequest } from "next/server";

import { buildCsp, makeNonce, NONCE_PATHS } from "@/lib/security/headers";
import { areaFor, can, homeFor } from "@/server/auth/can";
import { fromHeaders } from "@/server/auth/request-context";
import {
  deleteSessionByToken,
  loadSession,
  readSessionToken,
  SECURE_SESSION_COOKIE,
  SESSION_COOKIE,
  touchSession,
} from "@/server/auth/session";
import { evaluateSession, shouldTouch } from "@/server/auth/session-policy";
import { logAudit } from "@/server/services/audit";

export const config = {
  runtime: "nodejs",
  // Every page path (for the 301 redirect manager); assets, API routes and media are skipped.
  matcher: ["/((?!_next/|api/|media/|icons/|.*\\.[a-zA-Z0-9]{2,5}$).*)"],
};

const PROTECTED = /^\/(admin|account|staff|login\/2fa)(\/|$)/;

/** CMS redirects (Marketing → Redirects) for public paths. Never blocks the request on a DB error. */
async function cmsRedirect(req: NextRequest): Promise<NextResponse | null> {
  try {
    const { redirectTable, countRedirectHit } =
      await import("@/server/services/marketing/cms-extras");
    const { matchRedirect, normalizePath } = await import("@/lib/marketing/redirects");
    const hit = matchRedirect(req.nextUrl.pathname, await redirectTable());
    if (!hit) return null;
    countRedirectHit(normalizePath(req.nextUrl.pathname)!);
    const target = new URL(hit.toPath, req.url);
    if (hit.toPath.startsWith("/"))
      for (const [k, v] of req.nextUrl.searchParams)
        if (!target.searchParams.has(k)) target.searchParams.set(k, v);
    return NextResponse.redirect(target, hit.permanent ? 301 : 302);
  } catch (err) {
    console.warn("[middleware] redirect lookup failed:", (err as Error).message);
    return null;
  }
}

function toLogin(req: NextRequest, extra: Record<string, string> = {}) {
  const url = new URL("/login", req.url);
  const { pathname, search } = req.nextUrl;
  if (!pathname.startsWith("/login")) url.searchParams.set("callbackUrl", pathname + search);
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url);
  res.cookies.delete(SESSION_COOKIE);
  res.cookies.delete(SECURE_SESSION_COOKIE);
  return res;
}

export async function middleware(req: NextRequest) {
  const res = await route(req);
  // Redirects don't render; everything else carries the CSP chosen for this path.
  if (!res.headers.has("location"))
    res.headers.set("Content-Security-Policy", res.headers.get("x-bn-csp") ?? cspFor(req).csp);
  res.headers.delete("x-bn-csp");
  return res;
}

const DEV = process.env.NODE_ENV !== "production";
function cspFor(req: NextRequest): { csp: string; nonce?: string } {
  if (!NONCE_PATHS.test(req.nextUrl.pathname)) return { csp: buildCsp("static", { dev: DEV }) };
  const nonce = makeNonce();
  return { csp: buildCsp("nonce", { nonce, dev: DEV }), nonce };
}

/** NextResponse.next() that hands the nonce to Next.js (it stamps its own <script> tags with it). */
function next(req: NextRequest): NextResponse {
  const { csp, nonce } = cspFor(req);
  const headers = new Headers(req.headers);
  if (nonce) {
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", csp);
  }
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("x-bn-csp", csp);
  return res;
}

async function route(req: NextRequest): Promise<NextResponse> {
  const { pathname } = req.nextUrl;
  if (!PROTECTED.test(pathname)) return (await cmsRedirect(req)) ?? next(req);
  const token = readSessionToken(req.cookies);
  if (!token) return toLogin(req);

  const loaded = await loadSession(token);
  if (!loaded) return toLogin(req);
  const { session, user } = loaded;
  const isAdmin = can(user, "admin.access");
  const state = evaluateSession(session, {
    isAdmin,
    requires2fa: user.requires2fa,
    mfaEnrolled: user.mfaEnrolled,
  });
  const { ip, userAgent } = fromHeaders(req.headers);

  if (state === "expired") {
    await deleteSessionByToken(token);
    return toLogin(req, { reason: "expired" });
  }
  if (state === "idle") {
    await deleteSessionByToken(token);
    await logAudit({
      actor: { id: user.id },
      action: "SESSION_TIMEOUT",
      entity: "Session",
      entityId: session.id,
      reason: "30 minutes inactive",
      ip,
      userAgent,
    });
    return toLogin(req, { reason: "timeout" });
  }

  const callback = req.nextUrl.searchParams.get("callbackUrl");
  const withCb = (path: string) => {
    const url = new URL(path, req.url);
    const cb = pathname.startsWith("/login") ? callback : pathname + req.nextUrl.search;
    if (cb) url.searchParams.set("callbackUrl", cb);
    return url;
  };

  // The 2FA pages are only for sessions that still need the second factor.
  if (pathname.startsWith("/login/2fa")) {
    if (state === "valid") return NextResponse.redirect(new URL(homeFor(user), req.url));
    const isSetup = pathname.startsWith("/login/2fa/setup");
    if (state === "mfa_setup" && !isSetup) return NextResponse.redirect(withCb("/login/2fa/setup"));
    if (state === "mfa_verify" && isSetup) return NextResponse.redirect(withCb("/login/2fa"));
    return next(req);
  }

  if (state === "mfa_setup") return NextResponse.redirect(withCb("/login/2fa/setup"));
  if (state === "mfa_verify") return NextResponse.redirect(withCb("/login/2fa"));

  const area = areaFor(pathname);
  if (area && !can(user, area.permission)) {
    await logAudit({
      actor: { id: user.id },
      action: "PERMISSION_DENIED",
      entity: "Route",
      entityId: null,
      reason: `${area.permission} @ ${pathname}`,
      ip,
      userAgent,
    });
    // The 403 page is prerendered (no nonce), so it gets the allowlist policy.
    const denied = NextResponse.rewrite(new URL("/access-denied", req.url), { status: 403 });
    denied.headers.set("x-bn-csp", buildCsp("static", { dev: DEV }));
    return denied;
  }

  if (shouldTouch(session.lastActiveAt)) await touchSession(session.id);
  const res = next(req);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
