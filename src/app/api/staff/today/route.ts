import { NextResponse } from "next/server";

import { requirePermission } from "@/server/auth/current-user";
import { getStaffToday } from "@/server/services/staff-app/today";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Today snapshot for the staff app (kept in IndexedDB for offline use). */
export async function GET() {
  const user = await requirePermission("staffapp.access", {
    api: true,
    resource: "/api/staff/today",
  });
  const today = await getStaffToday(user.id);
  if (!today) return NextResponse.json({ error: "No staff profile" }, { status: 404 });
  return NextResponse.json(today, { headers: { "Cache-Control": "no-store" } });
}
