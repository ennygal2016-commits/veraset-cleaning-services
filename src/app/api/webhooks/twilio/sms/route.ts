import { twilioParams, verifyTwilioRequest } from "@/server/integrations/webhook-auth";
import { inboundSms } from "@/server/services/support/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const twiml = (reply?: string) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Response>${reply ? `<Message>${xml(reply)}</Message>` : ""}</Response>`,
    { headers: { "Content-Type": "text/xml" } },
  );

/**
 * Twilio "A message comes in" webhook for the business number. Verified with X-Twilio-Signature
 * (TWILIO_AUTH_TOKEN) against the public URL; without a token only non-production accepts it
 * (local simulation). Answers with TwiML: STOP/START/HELP confirmations, otherwise nothing.
 */
export async function POST(req: Request) {
  const params = await twilioParams(req);
  if (!params) return new Response("Bad payload", { status: 400 });
  const auth = verifyTwilioRequest(req, params);
  if (auth === "invalid") return new Response("Invalid signature", { status: 403 });
  if (auth === "unconfigured") return new Response("Twilio is not configured", { status: 503 });
  const count = Math.min(10, Number(params.NumMedia ?? 0) || 0);
  const media = Array.from({ length: count }, (_, i) => ({
    url: params[`MediaUrl${i}`] ?? "",
    contentType: params[`MediaContentType${i}`] ?? "",
  })).filter((m) => m.url.startsWith("https://"));
  try {
    const r = await inboundSms({
      from: params.From ?? "",
      to: params.To,
      body: params.Body ?? "",
      sid: params.MessageSid ?? params.SmsSid ?? "",
      media,
    });
    return twiml(r.reply);
  } catch (err) {
    console.error("[twilio-sms]", (err as Error).message);
    return new Response("Processing failed", { status: 500 }); // Twilio retries
  }
}
