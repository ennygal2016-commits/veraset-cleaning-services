import { env } from "@/env";
import { postmarkEventSchema, verifyBasicSecret } from "@/server/integrations/webhook-auth";
import { postmarkEvent, type PostmarkEvent } from "@/server/services/notify/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Postmark delivery / bounce / spam-complaint webhooks (same Basic-auth secret as inbound mail). */
export async function POST(req: Request) {
  if (!verifyBasicSecret(req, env.POSTMARK_INBOUND_SECRET))
    return new Response("Unauthorized", { status: 401 });
  const parsed = postmarkEventSchema.safeParse(await req.json().catch(() => null));
  const body = parsed.success ? (parsed.data as unknown as PostmarkEvent) : null;
  if (!body) return new Response("Bad payload", { status: 400 });
  return Response.json({ updated: await postmarkEvent(body) });
}
