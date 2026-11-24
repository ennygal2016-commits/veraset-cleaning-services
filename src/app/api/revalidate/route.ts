import { assertSameOrigin } from "@/server/security/csrf";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePermission } from "@/server/auth/current-user";
import { requestContext } from "@/server/auth/request-context";
import { logAudit } from "@/server/services/audit";
import { revalidateContent, TAGS, type ContentTag } from "@/server/services/content/cache";
import { verifyInternalRevalidateToken } from "@/server/services/content/revalidate-token";

const bodySchema = z.object({
  tags: z
    .array(z.enum(Object.values(TAGS) as [ContentTag, ...ContentTag[]]))
    .min(1)
    .optional(),
  paths: z
    .array(
      z
        .string()
        .regex(/^\/[\w\-/]*$/)
        .max(200),
    )
    .max(50)
    .optional(),
});

/**
 * POST /api/revalidate { tags?: ["content:services", …], paths?: ["/service-areas/ajax"] } — refresh
 * statically generated pages after a content change. Requires cms.edit, or the worker's internal
 * token (x-internal-token) when scheduled content goes live. The admin CMS calls revalidatePublic directly.
 */
export async function POST(req: Request) {
  const internal = verifyInternalRevalidateToken(req.headers.get("x-internal-token"));
  if (!internal) {
    const csrf = assertSameOrigin(req); // cookie-authenticated path only; the worker uses the internal token
    if (csrf) return csrf;
  }
  const user = internal
    ? null
    : await requirePermission("cms.edit", { api: true, resource: "/api/revalidate" });
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid tags" }, { status: 400 });
  const tags = parsed.data.tags ?? [TAGS.all];
  revalidateContent(tags);
  for (const p of parsed.data.paths ?? []) revalidatePath(p);
  if (user) {
    const { ip, userAgent } = await requestContext();
    await logAudit({
      actor: { id: user.id },
      action: "UPDATE",
      entity: "ContentCache",
      reason: `revalidate ${tags.join(", ")}`,
      ip,
      userAgent,
    });
  }
  return NextResponse.json({ revalidated: tags, paths: parsed.data.paths ?? [] });
}
