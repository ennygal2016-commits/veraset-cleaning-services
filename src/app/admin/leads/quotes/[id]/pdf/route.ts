import { requirePermission } from "@/server/auth/current-user";
import { pdfResponse, renderQuotePdf } from "@/server/services/crm/quote-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await requirePermission("leads.view", { api: true });
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const out = await renderQuotePdf(id);
  return out ? pdfResponse(out) : new Response("Not found", { status: 404 });
}
