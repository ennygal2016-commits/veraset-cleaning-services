import { verifyPayToken } from "@/server/services/billing/pay-link";
import { pdfResponse, renderInvoicePdf } from "@/server/services/billing/invoice-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Invoice PDF behind the signed pay link (same authorisation as the pay page). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const id = verifyPayToken((await params).token);
  const r = id ? await renderInvoicePdf(id) : null;
  return r && !r.number.startsWith("DRAFT-")
    ? pdfResponse(r)
    : new Response("Not found", { status: 404 });
}
