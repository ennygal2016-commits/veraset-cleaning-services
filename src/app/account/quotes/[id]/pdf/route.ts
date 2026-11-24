import { pdfResponse, renderQuotePdf } from "@/server/services/crm/quote-pdf";
import { getQuote } from "@/server/services/portal/quotes";
import { requirePortal } from "@/server/services/portal/scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Quote PDF. getQuote() is scoped (client + portal.quotes), so another client's quote id is a 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const scope = await requirePortal();
  const q = await getQuote(scope, (await params).id);
  if (!q) return new Response("Not found", { status: 404 });
  const out = await renderQuotePdf(q.id);
  return out ? pdfResponse(out) : new Response("Not found", { status: 404 });
}
