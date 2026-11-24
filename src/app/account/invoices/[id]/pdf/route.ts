import { pdfResponse, renderInvoicePdf } from "@/server/services/billing/invoice-pdf";
import { getInvoice } from "@/server/services/portal/invoices";
import { requirePortal } from "@/server/services/portal/scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Invoice PDF download. getInvoice() is scoped, so another client's invoice id is a 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const scope = await requirePortal();
  const invoice = await getInvoice(scope, (await params).id);
  if (!invoice) return new Response("Not found", { status: 404 });
  const r = await renderInvoicePdf(invoice.id);
  return r ? pdfResponse(r) : new Response("Not found", { status: 404 });
}
