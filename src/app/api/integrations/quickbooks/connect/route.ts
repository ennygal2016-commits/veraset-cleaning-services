import { NextResponse } from "next/server";

import { requirePermission } from "@/server/auth/current-user";
import { startConnect } from "@/server/services/accounting/qbo-connection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Starts QuickBooks OAuth: state in a short-lived httpOnly cookie, then off to Intuit. */
export async function GET(req: Request) {
  const user = await requirePermission("settings.manage", { api: true });
  const r = startConnect(user);
  if (!r.ok)
    return NextResponse.redirect(
      new URL(`/admin/settings/accounting?error=${encodeURIComponent(r.error)}`, req.url),
    );
  const res = NextResponse.redirect(r.url);
  res.cookies.set("bn_qbo_state", r.state, {
    httpOnly: true,
    secure: new URL(req.url).protocol === "https:",
    sameSite: "lax",
    path: "/api/integrations/quickbooks",
    maxAge: 600,
  });
  return res;
}
