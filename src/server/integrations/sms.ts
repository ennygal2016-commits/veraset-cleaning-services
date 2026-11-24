/**
 * Transactional SMS via Twilio's REST API. Without Twilio credentials, development writes each
 * message to .outbox/sms-*.json (like EMAIL_PROVIDER=console); production logs and skips.
 */
import "server-only";

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { env } from "@/env";

import { OUTBOX_DIR } from "./email";

export type SmsMessage = { to: string; body: string; tag?: string };

/** "(249) 979-3031" → "+12499793031"; null when it isn't a NANP number. */
export function toE164(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
}

export type SmsResult = { status: "sent" | "suppressed"; sid: string | null };

/** CASL: numbers that texted STOP get nothing until they text START (SmsOptOut). */
export async function isOptedOut(e164: string) {
  const { db } = await import("@/server/db");
  return Boolean(
    await db.smsOptOut.findUnique({ where: { phone: e164 }, select: { phone: true } }),
  );
}

export async function sendSms(message: SmsMessage): Promise<SmsResult> {
  const to = toE164(message.to);
  if (!to) throw new Error("Invalid SMS number");
  if (await isOptedOut(to)) {
    console.info(`[sms] suppressed ${message.tag ?? "message"}: ${to} opted out (STOP)`);
    return { status: "suppressed", sid: null };
  }
  const body = message.body.slice(0, 640);
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        // Delivery status (sent/delivered/undelivered/failed) comes back to the notification log.
        body: new URLSearchParams({
          To: to,
          From: env.TWILIO_FROM_NUMBER,
          Body: body,
          StatusCallback: `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/webhooks/twilio/status`,
        }),
      },
    );
    if (!res.ok) throw new Error(`Twilio responded ${res.status}`);
    const json = (await res.json().catch(() => ({}))) as { sid?: string };
    return { status: "sent", sid: json.sid ?? null };
  }
  if (env.NODE_ENV === "production") {
    console.warn(`[sms] Twilio not configured; skipped ${message.tag ?? "message"}`);
    return { status: "suppressed", sid: null };
  }
  const sid = `SMdev${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  console.info(`[sms] to=${to} ${body}`);
  await mkdir(OUTBOX_DIR, { recursive: true });
  await writeFile(
    path.join(OUTBOX_DIR, `sms-${Date.now()}-${to.replace(/\D/g, "")}.json`),
    JSON.stringify({ to, body, tag: message.tag, sid, sentAt: new Date().toISOString() }, null, 2),
  );
  return { status: "sent", sid };
}
