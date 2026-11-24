import { env } from "@/env";
import { postmarkInboundSchema, verifyBasicSecret } from "@/server/integrations/webhook-auth";
import { inboundEmail, type PostmarkInbound } from "@/server/services/support/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Postmark inbound webhook for support@ (Basic auth with POSTMARK_INBOUND_SECRET). */
export async function POST(req: Request) {
  if (!verifyBasicSecret(req, env.POSTMARK_INBOUND_SECRET))
    return new Response("Unauthorized", { status: 401 });
  const parsed = postmarkInboundSchema.safeParse(await req.json().catch(() => null));
  const payload = parsed.success ? (parsed.data as unknown as PostmarkInbound) : null;
  if (!payload) return new Response("Bad payload", { status: 400 });
  try {
    const r = await inboundEmail(payload);
    return Response.json({ received: true, ...r });
  } catch (err) {
    console.error("[postmark-inbound]", (err as Error).message);
    return new Response("Processing failed", { status: 500 }); // Postmark retries
  }
}
