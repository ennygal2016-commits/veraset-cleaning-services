import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { getTable, leadsCsv, parseLeadFilters } from "@/server/services/crm/leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** CSV of the leads matching the current filters (max 5,000 rows). Exports are audited. */
export async function GET(req: Request) {
  const user = await requirePermission("leads.view", { api: true });
  const f = parseLeadFilters(Object.fromEntries(new URL(req.url).searchParams));
  if (f.pipeline === "HIRING" && !can(user, "staff.view"))
    return new Response("Forbidden", { status: 403 });
  const rows = await getTable(f, 5000);
  const ctx = fromHeaders(req.headers);
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "Lead",
    after: { rows: rows.length, filters: f },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(`﻿${leadsCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="brightnest-leads-${f.pipeline.toLowerCase()}-${day}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
