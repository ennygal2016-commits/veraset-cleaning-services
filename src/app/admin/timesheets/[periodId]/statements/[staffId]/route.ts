import { auditDownload } from "@/server/services/audit";
import { requirePermission } from "@/server/auth/current-user";
import { getTimesheet } from "@/server/services/payroll";
import { renderContractorStatement } from "@/server/services/payroll-statement";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ periodId: string; staffId: string }> },
) {
  const user = await requirePermission("payroll.view", { api: true });
  const { periodId, staffId } = await params;
  const sheet = await getTimesheet(periodId);
  if (!sheet || !["APPROVED", "EXPORTED"].includes(sheet.period.status))
    return new Response("Not available until the period is approved", { status: 404 });
  const out = await renderContractorStatement(sheet, staffId);
  if (!out) return new Response("Not found", { status: 404 });
  await auditDownload(user, "PayStatement", staffId, `Statement for period ${periodId}`);
  return new Response(new Uint8Array(out.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${out.filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
