import { twilioParams, verifyTwilioRequest } from "@/server/integrations/webhook-auth";
import { twilioStatus } from "@/server/services/notify/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Twilio SMS status callbacks (StatusCallback on every outbound message), signature-checked. */
export async function POST(req: Request) {
  const params = await twilioParams(req);
  if (!params) return new Response("Bad payload", { status: 400 });
  const auth = verifyTwilioRequest(req, params);
  if (auth === "invalid") return new Response("Invalid signature", { status: 403 });
  if (auth === "unconfigured") return new Response("Twilio is not configured", { status: 503 });
  await twilioStatus(
    params.MessageSid ?? params.SmsSid ?? "",
    params.MessageStatus ?? params.SmsStatus ?? "",
    params.ErrorCode ?? null,
  );
  return new Response(null, { status: 204 });
}
