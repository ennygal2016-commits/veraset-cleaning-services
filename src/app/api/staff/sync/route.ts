import { assertSameOrigin } from "@/server/security/csrf";
import { NextResponse, type NextRequest } from "next/server";

import { requirePermission } from "@/server/auth/current-user";
import { applyBatch, syncBodySchema } from "@/server/services/staff-app/sync";
import { getStaffToday } from "@/server/services/staff-app/today";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Offline queue flush: applies ops once each, in order, and returns a fresh Today snapshot. */
export async function POST(req: NextRequest) {
  const csrf = assertSameOrigin(req);
  if (csrf) return csrf;
  const user = await requirePermission("staffapp.access", {
    api: true,
    resource: "/api/staff/sync",
  });
  const body = syncBodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const results = await applyBatch(user.id, body.data.ops);
  return NextResponse.json(
    { results, today: await getStaffToday(user.id) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
