import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { requirePermission } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { completeConnect } from "@/server/services/accounting/qbo-connection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Intuit redirects here with ?code&realmId&state (or ?error). Tokens are stored encrypted. */
export async function GET(req: Request) {
  const user = await requirePermission("settings.manage", { api: true });
  const url = new URL(req.url);
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/admin/settings/accounting?${q}`, req.url));
    res.cookies.delete({ name: "bn_qbo_state", path: "/api/integrations/quickbooks" });
    return res;
  };
  if (url.searchParams.get("error"))
    return back(`error=${encodeURIComponent("QuickBooks connection was cancelled.")}`);
  try {
    const r = await completeConnect(
      user,
      {
        code: url.searchParams.get("code") ?? "",
        realmId: url.searchParams.get("realmId") ?? "",
        state: url.searchParams.get("state") ?? "",
        expectedState: (await cookies()).get("bn_qbo_state")?.value,
      },
      fromHeaders(req.headers),
    );
    return back(r.ok ? "connected=1" : `error=${encodeURIComponent(r.error)}`);
  } catch (err) {
    return back(`error=${encodeURIComponent(`QuickBooks: ${(err as Error).message}`)}`);
  }
}
