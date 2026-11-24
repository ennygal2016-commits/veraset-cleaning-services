import { requirePermission } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { clientsCsv, listClients, parseClientFilters } from "@/server/services/clients/list";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** CSV of the clients matching the current filters. Audited (EXPORT). */
export async function GET(req: Request) {
  const user = await requirePermission("clients.export", { api: true });
  const f = parseClientFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { rows } = await listClients(f, 50_000);
  const ctx = fromHeaders(req.headers);
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "Client",
    after: { rows: rows.length, filters: f },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return new Response(`﻿${clientsCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="brightnest-clients-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
