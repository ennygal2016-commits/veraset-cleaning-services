import { NextResponse, type NextRequest } from "next/server";

import { homeFor, safeCallbackUrl } from "@/server/auth/can";
import { getCurrentSession } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Landing point after a magic-link sign-in (Auth.js redirects here). Records how the session was
 * created, then routes to 2FA, the callback URL, or the user's home area.
 */
export async function GET(req: NextRequest) {
  const s = await getCurrentSession();
  const callbackUrl = req.nextUrl.searchParams.get("callbackUrl");
  const to = (path: string) => NextResponse.redirect(new URL(path, req.url));
  if (!s) return to("/login");

  if (!s.session.method) {
    const { ip, userAgent } = fromHeaders(req.headers);
    await db.session.update({
      where: { id: s.session.id },
      data: { method: "magic-link", ipAddress: ip, userAgent: userAgent?.slice(0, 500) },
    });
  }

  const cb = callbackUrl ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : "";
  if (s.state === "mfa_setup") return to(`/login/2fa/setup${cb}`);
  if (s.state === "mfa_verify") return to(`/login/2fa${cb}`);
  return to(safeCallbackUrl(callbackUrl, s.user) ?? homeFor(s.user));
}
