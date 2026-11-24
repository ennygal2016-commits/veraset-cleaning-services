import { fromHeaders } from "@/server/auth/request-context";
import { pollChat, postChat, startChat } from "@/server/services/support/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const token = (req: Request) => req.headers.get("x-chat-token") ?? "";

/** Website chat: POST { action: "start", name, email, message } or { action: "post", message } with X-Chat-Token. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r =
    body.action === "start"
      ? await startChat(body, fromHeaders(req.headers).ip ?? null)
      : await postChat(token(req), body);
  return r.ok ? Response.json(r) : Response.json({ error: r.error }, { status: r.status });
}

/** Poll the conversation (public replies only). */
export async function GET(req: Request) {
  const r = await pollChat(token(req));
  return r
    ? Response.json(r, { headers: { "Cache-Control": "no-store" } })
    : Response.json({ error: "Not found" }, { status: 404 });
}
