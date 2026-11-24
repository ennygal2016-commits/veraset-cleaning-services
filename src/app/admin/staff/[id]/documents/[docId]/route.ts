import { auditDownload } from "@/server/services/audit";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; docId: string }> },
) {
  const user = await requirePermission("staff.view", { api: true });
  const { id, docId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(docId))
    return new Response("Not found", { status: 404 });
  const d = await db.staffDocument.findFirst({
    where: { id: docId, staffId: id, deletedAt: null },
  });
  if (!d?.storageKey) return new Response("Not found", { status: 404 });
  await auditDownload(user, "StaffDocument", d.id, `Downloaded ${d.name}`);
  return Response.redirect(new URL(await signedReadUrl(d.storageKey, 300, d.name), req.url), 302);
}
