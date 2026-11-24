import { requirePermission } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { listStaff, parseStaffFilters, staffCsv } from "@/server/services/staff/directory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Staff CSV (no sensitive fields). Audited. */
export async function GET(req: Request) {
  const user = await requirePermission("staff.view", { api: true });
  const rows = await listStaff(
    parseStaffFilters(Object.fromEntries(new URL(req.url).searchParams)),
  );
  const ctx = fromHeaders(req.headers);
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "Staff",
    after: { rows: rows.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return new Response(`﻿${staffCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="brightnest-staff-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
