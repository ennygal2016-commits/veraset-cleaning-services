/**
 * Outgoing webhooks (Zapier and friends). emitEvent(event, data) creates one WebhookDelivery per
 * active endpoint subscribed to the event and delivers it (inline in dev/test, BullMQ otherwise).
 * Each POST carries Brightnest-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")> and
 * Brightnest-Event / Brightnest-Delivery headers. Non-2xx or network errors retry with backoff
 * (1, 5, 30, 120, 720 min; 6 attempts), then stay FAILED for a manual retry from the log.
 */
import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { env } from "@/env";
import { can, type AuthUser } from "@/server/auth/can";
import { decrypt, encrypt } from "@/server/crypto";
import { db } from "@/server/db";
import { enqueue } from "@/server/jobs/queues";
import { logAudit } from "@/server/services/audit";

export const WEBHOOK_EVENTS = [
  "booking.created",
  "booking.confirmed",
  "booking.cancelled",
  "job.completed",
  "invoice.created",
  "invoice.paid",
  "payment.refunded",
  "ticket.created",
  "lead.created",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
const BACKOFF_MIN = [1, 5, 30, 120, 720];
export const MAX_WEBHOOK_ATTEMPTS = 6;
const inline = () =>
  (process.env.NOTIFY_DELIVERY ?? (env.NODE_ENV === "production" ? "queue" : "inline")) ===
  "inline";

/** Signature header value (also documented for integrators). */
export function signPayload(secret: string, body: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

/** Receiver-side check (used by our tests; integrators do the same with their secret). */
export function verifySignature(
  secret: string,
  body: string,
  header: string | null,
  toleranceSec = 300,
  now = Date.now(),
) {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return false;
  if (Math.abs(now / 1000 - Number(m[1])) > toleranceSec) return false;
  const want = Buffer.from(signPayload(secret, body, Number(m[1])).split("v1=")[1]!, "hex");
  const got = Buffer.from(m[2]!, "hex");
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Fire an event to subscribed endpoints. Best-effort: never throws. */
export async function emitEvent(
  event: WebhookEvent,
  data: Record<string, unknown>,
  now = new Date(),
) {
  try {
    const endpoints = await db.webhookEndpoint.findMany({
      where: {
        active: true,
        deletedAt: null,
        OR: [{ events: { has: event } }, { events: { isEmpty: true } }],
      },
      select: { id: true },
    });
    for (const e of endpoints) {
      const d = await db.webhookDelivery.create({
        data: {
          endpointId: e.id,
          event,
          payload: { id: "", event, createdAt: now.toISOString(), data } as Prisma.InputJsonValue,
          nextAttemptAt: now,
        },
      });
      await db.webhookDelivery.update({
        where: { id: d.id },
        data: {
          payload: { id: d.id, event, createdAt: now.toISOString(), data } as Prisma.InputJsonValue,
        },
      });
      if (inline()) await deliverWebhook(d.id, now).catch(() => null);
      else await enqueue("webhook.deliver", { deliveryId: d.id }, { jobId: `wh-${d.id}` });
    }
    return endpoints.length;
  } catch (err) {
    console.error(`[webhooks] emit ${event} failed: ${(err as Error).message}`);
    return 0;
  }
}

export async function deliverWebhook(
  id: string,
  now = new Date(),
): Promise<"succeeded" | "failed" | "retry" | "skipped"> {
  const d = await db.webhookDelivery.findUnique({ where: { id }, include: { endpoint: true } });
  if (!d || d.status === "SUCCEEDED" || !d.endpoint.active || d.endpoint.deletedAt)
    return "skipped";
  const body = JSON.stringify(d.payload);
  const attempts = d.attempts + 1;
  let status: number | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(d.endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Brightnest-Webhooks/1.0",
        "Brightnest-Event": d.event,
        "Brightnest-Delivery": d.id,
        "Brightnest-Signature": signPayload(
          decrypt(d.endpoint.secretEnc, "WebhookEndpoint.secret"),
          body,
          Math.floor(now.getTime() / 1000),
        ),
      },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    status = res.status;
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (err) {
    error = (err as Error).message.slice(0, 300);
  }
  if (!error) {
    await db.webhookDelivery.update({
      where: { id },
      data: {
        status: "SUCCEEDED",
        attempts,
        lastStatusCode: status,
        lastError: null,
        deliveredAt: now,
        nextAttemptAt: null,
      },
    });
    return "succeeded";
  }
  const final = attempts >= MAX_WEBHOOK_ATTEMPTS;
  const wait = BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)]!;
  await db.webhookDelivery.update({
    where: { id },
    data: {
      status: final ? "FAILED" : "PENDING",
      attempts,
      lastStatusCode: status,
      lastError: error,
      nextAttemptAt: final ? null : new Date(now.getTime() + wait * 60_000),
    },
  });
  return final ? "failed" : "retry";
}

/** Worker (every minute): pending deliveries whose retry time has come. */
export async function retryWebhooks(now = new Date(), limit = 100) {
  const due = await db.webhookDelivery.findMany({
    where: { status: "PENDING", nextAttemptAt: { lte: now } },
    orderBy: { nextAttemptAt: "asc" },
    take: limit,
    select: { id: true },
  });
  let ok = 0;
  for (const d of due) if ((await deliverWebhook(d.id, now)) === "succeeded") ok++;
  return { tried: due.length, succeeded: ok };
}

// ── Endpoint management (settings.manage) ──────────────────────────────────────────────────────
type Actor = Pick<AuthUser, "id" | "permissions">;
export const endpointSchema = z.object({
  id: z.uuid().optional(),
  url: z
    .url("Enter the full https:// address")
    .refine((u) => u.startsWith("https://") || env.NODE_ENV !== "production", "Use https"),
  description: z.string().trim().max(200).optional(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).default([]),
  active: z.boolean().default(true),
});

export async function saveEndpoint(
  user: Actor,
  raw: z.input<typeof endpointSchema>,
): Promise<{ ok: true; id: string; secret?: string } | { ok: false; error: string }> {
  if (!can(user, "settings.manage"))
    return { ok: false, error: "Only owners can manage webhooks." };
  const p = endpointSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the webhook." };
  const d = p.data;
  if (d.id) {
    await db.webhookEndpoint.update({
      where: { id: d.id },
      data: { url: d.url, description: d.description || null, events: d.events, active: d.active },
    });
    await logAudit({
      actor: { id: user.id },
      action: "UPDATE",
      entity: "WebhookEndpoint",
      entityId: d.id,
      after: { url: d.url, events: d.events, active: d.active },
    });
    return { ok: true, id: d.id };
  }
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  const e = await db.webhookEndpoint.create({
    data: {
      url: d.url,
      description: d.description || null,
      events: d.events,
      active: d.active,
      secretEnc: encrypt(secret, "WebhookEndpoint.secret"),
      createdById: user.id,
    },
  });
  await logAudit({
    actor: { id: user.id },
    action: "CREATE",
    entity: "WebhookEndpoint",
    entityId: e.id,
    after: { url: d.url, events: d.events },
  });
  return { ok: true, id: e.id, secret };
}

/** New signing secret (shown once). */
export async function rotateSecret(user: Actor, id: string) {
  if (!can(user, "settings.manage"))
    return { ok: false as const, error: "Only owners can manage webhooks." };
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  const { count } = await db.webhookEndpoint.updateMany({
    where: { id, deletedAt: null },
    data: { secretEnc: encrypt(secret, "WebhookEndpoint.secret") },
  });
  if (!count) return { ok: false as const, error: "Webhook not found." };
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "WebhookEndpoint",
    entityId: id,
    after: { secretRotated: true },
  });
  return { ok: true as const, secret };
}

export async function deleteEndpoint(user: Actor, id: string) {
  if (!can(user, "settings.manage"))
    return { ok: false as const, error: "Only owners can manage webhooks." };
  await db.webhookEndpoint.updateMany({
    where: { id },
    data: { deletedAt: new Date(), active: false },
  });
  await logAudit({
    actor: { id: user.id },
    action: "DELETE",
    entity: "WebhookEndpoint",
    entityId: id,
  });
  return { ok: true as const };
}

/** Manual retry from the log (resets the attempt budget). */
export async function retryDelivery(user: Actor, id: string) {
  if (!can(user, "settings.manage"))
    return { ok: false as const, error: "Only owners can manage webhooks." };
  await db.webhookDelivery.updateMany({
    where: { id },
    data: { status: "PENDING", attempts: 0, nextAttemptAt: new Date() },
  });
  const r = await deliverWebhook(id);
  return r === "succeeded"
    ? { ok: true as const, message: "Delivered" }
    : { ok: false as const, error: "Still failing. See the error in the log." };
}

/** "Send test event" to one endpoint. */
export async function sendTestEvent(user: Actor, endpointId: string) {
  if (!can(user, "settings.manage"))
    return { ok: false as const, error: "Only owners can manage webhooks." };
  const d = await db.webhookDelivery.create({
    data: { endpointId, event: "test.ping", payload: {}, nextAttemptAt: new Date() },
  });
  await db.webhookDelivery.update({
    where: { id: d.id },
    data: {
      payload: {
        id: d.id,
        event: "test.ping",
        createdAt: new Date().toISOString(),
        data: { message: "Hello from Brightnest" },
      },
    },
  });
  const r = await deliverWebhook(d.id);
  return r === "succeeded"
    ? { ok: true as const, message: "Test delivered" }
    : { ok: false as const, error: "The endpoint didn't accept the test. See the log." };
}
