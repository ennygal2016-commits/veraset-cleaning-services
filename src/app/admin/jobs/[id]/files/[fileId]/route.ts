import { auditDownload } from "@/server/services/audit";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; fileId: string }> },
) {
  const user = await requirePermission("jobs.view", { api: true });
  const { id, fileId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(fileId))
    return new Response("Not found", { status: 404 });
  const f = await db.jobAttachment.findFirst({ where: { id: fileId, jobId: id, deletedAt: null } });
  if (!f) return new Response("Not found", { status: 404 });
  await auditDownload(user, "JobAttachment", f.id, `Downloaded ${f.name}`);
  return Response.redirect(new URL(await signedReadUrl(f.storageKey, 300, f.name), req.url), 302);
}
