import { assertSameOrigin } from "@/server/security/csrf";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { requirePermission } from "@/server/auth/current-user";
import { presignPhoto } from "@/server/services/staff-app/photos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ jobId: z.uuid(), contentType: z.string().max(40) });

/** Presigned upload URL for a job photo (assigned crew only). */
export async function POST(req: NextRequest) {
  const csrf = assertSameOrigin(req);
  if (csrf) return csrf;
  const user = await requirePermission("staffapp.access", {
    api: true,
    resource: "/api/staff/photos",
  });
  const d = body.safeParse(await req.json().catch(() => null));
  if (!d.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const r = await presignPhoto(user.id, d.data.jobId, d.data.contentType);
  return NextResponse.json(r, {
    status: r.ok ? 200 : 403,
    headers: { "Cache-Control": "no-store" },
  });
}
