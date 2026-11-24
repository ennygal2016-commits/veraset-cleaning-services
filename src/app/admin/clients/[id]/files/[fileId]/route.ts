import { auditDownload } from "@/server/services/audit";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Client file download: permission check, then a 5-minute signed URL (S3 or local HMAC). */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; fileId: string }> },
) {
  const user = await requirePermission("clients.view", { api: true });
  const { id, fileId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(fileId))
    return new Response("Not found", { status: 404 });
  const f = await db.clientFile.findFirst({ where: { id: fileId, clientId: id, deletedAt: null } });
  if (!f) return new Response("Not found", { status: 404 });
  await auditDownload(user, "ClientFile", f.id, `Downloaded ${f.name}`);
  return Response.redirect(new URL(await signedReadUrl(f.storageKey, 300, f.name), _req.url), 302);
}
