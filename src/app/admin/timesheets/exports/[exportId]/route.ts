import { requirePermission } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";
import { logAudit } from "@/server/services/audit";
import { readExportFile } from "@/server/services/payroll-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Download a generated payroll file (audited). Local storage streams; S3 redirects to a signed URL. */
export async function GET(req: Request, { params }: { params: Promise<{ exportId: string }> }) {
  const user = await requirePermission("payroll.view", { api: true });
  const { exportId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(exportId)) return new Response("Not found", { status: 404 });
  const e = await db.payrollExport.findUnique({
    where: { id: exportId },
    include: { payPeriod: { select: { startDate: true } } },
  });
  if (!e?.fileKey) return new Response("Not found", { status: 404 });
  const ctx = fromHeaders(req.headers);
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "PayrollExport",
    entityId: e.id,
    after: { downloaded: true },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  const name = `brightnest-payroll-${e.provider}-${e.payPeriod.startDate.toISOString().slice(0, 10)}.csv`;
  const bytes = await readExportFile(e.fileKey);
  if (bytes)
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  return Response.redirect(new URL(await signedReadUrl(e.fileKey, 300, name), req.url), 302);
}
