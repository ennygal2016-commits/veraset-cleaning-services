import { requirePermission } from "@/server/auth/current-user";
import { pdfResponse, renderInvoicePdf } from "@/server/services/billing/invoice-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Office PDF download (invoices.view). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requirePermission("invoices.view", { api: true });
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const r = await renderInvoicePdf(id);
  return r ? pdfResponse(r) : new Response("Not found", { status: 404 });
}
