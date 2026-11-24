import { requirePermission } from "@/server/auth/current-user";
import { fromHeaders } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { collectClientData } from "@/server/services/clients/privacy-export";
import { renderClientExportPdf } from "@/server/services/clients/privacy-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PIPEDA access request: all data for one client as JSON or PDF. Audited (EXPORT). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("clients.export", { api: true });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const data = await collectClientData(id);
  if (!data) return new Response("Not found", { status: 404 });
  const format = new URL(req.url).searchParams.get("format") === "pdf" ? "pdf" : "json";
  const ctx = fromHeaders(req.headers);
  await logAudit({
    actor: { id: user.id },
    action: "EXPORT",
    entity: "Client",
    entityId: id,
    after: { format, purpose: "PIPEDA access request" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  const name = `brightnest-client-${data.client.number}-data-${new Date().toISOString().slice(0, 10)}`;
  const headers = {
    "Cache-Control": "private, no-store",
    "Content-Disposition": `attachment; filename="${name}.${format}"`,
  };
  if (format === "pdf")
    return new Response(new Uint8Array(await renderClientExportPdf(data)), {
      headers: { ...headers, "Content-Type": "application/pdf" },
    });
  return new Response(JSON.stringify(data, null, 2), {
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}
