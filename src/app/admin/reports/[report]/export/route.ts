import { NextResponse } from "next/server";

import { reportFilename, reportToCsv } from "@/lib/reports/export";
import { REPORT_BY_KEY } from "@/lib/reports/registry";
import { requirePermission } from "@/server/auth/current-user";
import { requestContext } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { runReport } from "@/server/services/reports";
import { renderReportPdf } from "@/server/services/reports/pdf";
import { companyVars } from "@/server/services/notify/templates";

export const runtime = "nodejs";

/** GET /admin/reports/{key}/export?format=csv|pdf&preset=…&from=…&to=…&filters — audited EXPORT. */
export async function GET(req: Request, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  const def = REPORT_BY_KEY.get(report);
  if (!def) return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  const user = await requirePermission(def.permission, {
    api: true,
    resource: `/admin/reports/${report}/export`,
  });
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const run = await runReport({
    key: report,
    params: Object.fromEntries(url.searchParams),
    viewer: user,
  });
  if (!run.ok) return NextResponse.json({ error: run.error }, { status: run.status });
  const { ip, userAgent } = await requestContext();
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "Report",
    reason: `${report} ${format} ${run.range.from}..${run.range.to}`,
    after: { filters: run.filters },
    ip,
    userAgent,
  });
  const name = reportFilename(report, run.range.from, run.range.to, format);
  if (format === "csv") {
    return new NextResponse(reportToCsv(run.result), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }
  const pdf = await renderReportPdf(run.result, { company: (await companyVars()).name });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
