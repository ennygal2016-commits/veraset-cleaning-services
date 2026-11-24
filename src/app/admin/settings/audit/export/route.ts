import { NextResponse } from "next/server";

import { parseAuditFilters } from "@/lib/settings/audit";
import { requirePermission } from "@/server/auth/current-user";
import { requestContext } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { auditCsv } from "@/server/services/settings/audit-log";

export const runtime = "nodejs";

/** GET /admin/settings/audit/export?actor=…&entity=…&action=…&from=…&to=… — the export itself is audited. */
export async function GET(req: Request) {
  const user = await requirePermission("audit.view", {
    api: true,
    resource: "/admin/settings/audit/export",
  });
  const f = parseAuditFilters(Object.fromEntries(new URL(req.url).searchParams));
  const { csv, rows } = await auditCsv(f);
  const { ip, userAgent } = await requestContext();
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "AuditLog",
    reason: `${rows} entries`,
    after: { filters: { ...f, page: undefined } },
    ip,
    userAgent,
  });
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(
    new Date(),
  );
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-log-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
