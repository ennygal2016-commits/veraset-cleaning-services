import { NextResponse } from "next/server";

import { requestContext } from "@/server/auth/request-context";
import { unsubscribe } from "@/server/services/marketing/consent";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** RFC 8058 one-click unsubscribe (mail clients POST "List-Unsubscribe=One-Click" here). No login. */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = z
    .string()
    .max(300)
    .regex(/^[\w.-]+$/)
    .safeParse((await params).token);
  if (!token.success) return NextResponse.json({ error: "Invalid link" }, { status: 400 });
  const r = await unsubscribe(token.data, { ...(await requestContext()), source: "one-click" });
  return r.ok
    ? NextResponse.json({ unsubscribed: true })
    : NextResponse.json({ error: r.error }, { status: 400 });
}
