/**
 * Transactional email. Transport chosen by EMAIL_PROVIDER:
 * - console  — dev/test: logs and writes each message to .outbox/ (read it, or let e2e tests do so)
 * - smtp     — Mailpit locally (http://localhost:8025) or any SMTP server
 * - postmark / resend — production providers via their HTTP APIs
 * React Email templates replace the inline HTML in Phase 17.
 */
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { env } from "@/env";

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  tag?: string;
  attachments?: EmailAttachment[];
  /** Replies go here (support@ for ticket mail, so they come back through the inbound webhook) */
  replyTo?: string;
  /** Extra headers, e.g. List-Unsubscribe + List-Unsubscribe-Post for campaigns (RFC 8058). */
  headers?: Record<string, string>;
  /** Postmark message stream ("broadcast" for campaigns). */
  stream?: "outbound" | "broadcast";
};

/** Attachments: text (an .ics invite) or binary (a report PDF). */
export type EmailAttachment = {
  filename: string;
  content: string | Uint8Array;
  contentType: string;
};
const b64 = (c: string | Uint8Array) => Buffer.from(c).toString("base64");

/** EMAIL_PROVIDER=console output. On Vercel only the temp folder is writable. */
export const OUTBOX_DIR = path.join(env.VERCEL ? os.tmpdir() : process.cwd(), ".outbox");

export type EmailResult = { messageId: string | null };

/** Sends one email; returns the provider's message id (Postmark MessageID, Resend id) for delivery webhooks. */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  switch (env.EMAIL_PROVIDER) {
    case "console":
      return sendToConsole(message);
    case "smtp":
      return sendSmtp(message);
    case "postmark":
      return sendPostmark(message);
    case "resend":
      return sendResend(message);
  }
}

async function sendToConsole(m: EmailMessage): Promise<EmailResult> {
  if (env.NODE_ENV === "production")
    throw new Error("EMAIL_PROVIDER=console is not allowed in production");
  console.info(`[email] to=${m.to} subject="${m.subject}"\n${m.text}`);
  await mkdir(OUTBOX_DIR, { recursive: true });
  const file = `${Date.now()}-${m.to.replace(/[^a-z0-9@.]/gi, "_")}.json`;
  await writeFile(
    path.join(OUTBOX_DIR, file),
    JSON.stringify(
      {
        ...m,
        attachments: m.attachments?.map((a) =>
          typeof a.content === "string"
            ? a
            : { filename: a.filename, contentType: a.contentType, bytes: a.content.byteLength },
        ),
        from: env.EMAIL_FROM,
        sentAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  for (const a of m.attachments ?? [])
    await writeFile(path.join(OUTBOX_DIR, `${file}.${a.filename}`), a.content);
  return { messageId: `console-${file}` };
}

async function sendSmtp(m: EmailMessage): Promise<EmailResult> {
  const { createTransport } = await import("nodemailer");
  const transport = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
  });
  const info = await transport.sendMail({
    from: env.EMAIL_FROM,
    to: m.to,
    replyTo: m.replyTo,
    subject: m.subject,
    html: m.html,
    text: m.text,
    attachments: m.attachments?.map((a) => ({
      filename: a.filename,
      content: typeof a.content === "string" ? a.content : Buffer.from(a.content),
      contentType: a.contentType,
    })),
    headers: m.headers,
  });
  return { messageId: info.messageId ?? null };
}

async function sendPostmark(m: EmailMessage): Promise<EmailResult> {
  if (!env.POSTMARK_SERVER_TOKEN) throw new Error("POSTMARK_SERVER_TOKEN is not set");
  const res = await fetch("https://api.postmarkapp.com/email", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Postmark-Server-Token": env.POSTMARK_SERVER_TOKEN,
    },
    body: JSON.stringify({
      From: env.EMAIL_FROM,
      To: m.to,
      ReplyTo: m.replyTo,
      Subject: m.subject,
      HtmlBody: m.html,
      TextBody: m.text,
      Tag: m.tag,
      MessageStream: m.stream ?? "outbound",
      Headers: m.headers
        ? Object.entries(m.headers).map(([Name, Value]) => ({ Name, Value }))
        : undefined,
      Attachments: m.attachments?.map((a) => ({
        Name: a.filename,
        Content: b64(a.content),
        ContentType: a.contentType,
      })),
    }),
  });
  if (!res.ok) throw new Error(`Postmark error ${res.status}`);
  return {
    messageId: ((await res.json().catch(() => ({}))) as { MessageID?: string }).MessageID ?? null,
  };
}

async function sendResend(m: EmailMessage): Promise<EmailResult> {
  if (!env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [m.to],
      reply_to: m.replyTo,
      subject: m.subject,
      html: m.html,
      text: m.text,
      tags: m.tag ? [{ name: "type", value: m.tag }] : undefined,
      headers: m.headers,
      attachments: m.attachments?.map((a) => ({ filename: a.filename, content: b64(a.content) })),
    }),
  });
  if (!res.ok) throw new Error(`Resend error ${res.status}`);
  return { messageId: ((await res.json().catch(() => ({}))) as { id?: string }).id ?? null };
}

// ─── Auth emails ───────────────────────────────────────────────────────────────
const shell = (title: string, body: string, cta: { url: string; label: string }) => `<!doctype html>
<html lang="en"><body style="margin:0;background:#F5F8F7;font-family:Inter,Arial,sans-serif;color:#0B2230">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#FFFFFF;border-radius:20px;padding:32px">
<tr><td><p style="font-size:20px;font-weight:700;margin:0 0 24px">Veraset</p>
<h1 style="font-size:24px;margin:0 0 12px">${title}</h1>
<p style="font-size:16px;line-height:1.6;color:#3C5260;margin:0 0 24px">${body}</p>
<a href="${cta.url}" style="display:inline-block;background:#0E7C66;color:#FFFFFF;text-decoration:none;font-weight:600;padding:14px 26px;border-radius:999px">${cta.label}</a>
<p style="font-size:13px;color:#5B6E7A;margin:24px 0 0">If you didn't ask for this, you can ignore this email.</p>
</td></tr></table></td></tr></table></body></html>`;

export function magicLinkEmail(to: string, url: string): EmailMessage {
  return {
    to,
    tag: "magic-link",
    subject: "Your Veraset sign-in link",
    html: shell(
      "Sign in to Veraset",
      "Use the button below to sign in. The link works once and expires in 15 minutes.",
      { url, label: "Sign in" },
    ),
    text: `Sign in to Veraset (link expires in 15 minutes):\n${url}\n\nIf you didn't ask for this, ignore this email.`,
  };
}

export function passwordResetEmail(to: string, url: string): EmailMessage {
  return {
    to,
    tag: "password-reset",
    subject: "Reset your Veraset password",
    html: shell(
      "Reset your password",
      "Use the button below to choose a new password. The link works once and expires in 60 minutes.",
      { url, label: "Choose a new password" },
    ),
    text: `Reset your Veraset password (link expires in 60 minutes):\n${url}\n\nIf you didn't ask for this, ignore this email.`,
  };
}
