/**
 * Website chat: a visitor starts a conversation (name, optional email, message) and gets a random
 * token kept in their browser; only its sha256 is stored (Ticket.chatTokenHash). With the token they
 * post more messages and poll for the team's public replies — never internal notes.
 */
import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { z } from "zod";

import { db } from "@/server/db";
import { chatMessageLimiter, chatStartLimiter } from "@/server/services/public-form-limits";

import { addClientMessage, clientByEmail, openTicket } from "./tickets";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export const chatStartSchema = z.object({
  name: z.string().trim().min(1, "Tell us your name").max(80),
  email: z.union([z.literal(""), z.email("Check the email address")]).optional(),
  message: z.string().trim().min(2, "Write a message").max(2000),
  /** Honeypot: humans never fill it */
  company: z.string().max(0).optional(),
});

type Fail = { ok: false; error: string; status: number };

export async function startChat(
  raw: unknown,
  ip: string | null,
): Promise<{ ok: true; token: string; ticketNumber: number } | Fail> {
  const p = chatStartSchema.safeParse(raw);
  if (!p.success)
    return { ok: false, error: p.error.issues[0]?.message ?? "Check the form.", status: 400 };
  if (!(await chatStartLimiter().consume(`chat|${ip ?? "unknown"}`)).allowed)
    return {
      ok: false,
      error: "Too many chats from this connection. Please call or email us.",
      status: 429,
    };
  const token = randomBytes(24).toString("base64url");
  const email = p.data.email ? p.data.email.toLowerCase() : null;
  const match = email ? await clientByEmail(email) : null;
  const t = await openTicket({
    channel: "CHAT",
    subject: `Chat: ${p.data.message.slice(0, 60)}`,
    body: p.data.message,
    authorType: "CLIENT",
    clientId: match?.clientId ?? null,
    contactName: p.data.name,
    contactEmail: email,
    chatTokenHash: hash(token),
  });
  return { ok: true, token, ticketNumber: t.number };
}

async function byToken(token: string) {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  return db.ticket.findUnique({
    where: { chatTokenHash: hash(token) },
    select: { id: true, number: true, status: true, deletedAt: true },
  });
}

export async function postChat(token: string, raw: unknown): Promise<{ ok: true } | Fail> {
  const t = await byToken(token);
  if (!t || t.deletedAt)
    return { ok: false, error: "This chat has ended. Start a new one.", status: 404 };
  if (t.status === "CLOSED")
    return { ok: false, error: "This chat is closed. Start a new one.", status: 409 };
  const p = z.object({ message: z.string().trim().min(1).max(2000) }).safeParse(raw);
  if (!p.success) return { ok: false, error: "Write a message.", status: 400 };
  if (!(await chatMessageLimiter().consume(`chat|${t.id}`)).allowed)
    return { ok: false, error: "Slow down a little. We have your messages.", status: 429 };
  await addClientMessage(t.id, { body: p.data.message, channel: "CHAT" });
  return { ok: true };
}

export async function pollChat(token: string) {
  const t = await byToken(token);
  if (!t || t.deletedAt) return null;
  const messages = await db.ticketMessage.findMany({
    where: { ticketId: t.id, isInternal: false, authorType: { in: ["CLIENT", "OFFICE"] } },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, authorType: true, body: true, createdAt: true },
  });
  return {
    number: t.number,
    status: t.status,
    messages: messages.map((m) => ({
      id: m.id,
      from: m.authorType === "CLIENT" ? ("you" as const) : ("team" as const),
      body: m.body,
      at: m.createdAt.toISOString(),
    })),
  };
}
