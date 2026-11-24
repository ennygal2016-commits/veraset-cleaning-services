/**
 * Settings → Notifications: list events with per-channel on/off and "edited" state, edit a template
 * (subject/body), preview with the event's sample data, send a test to yourself, reset to default,
 * and the delivery log (filter by status / channel / event / recipient).
 */
import "server-only";

import type { Channel, NotificationStatus, Prisma } from "@prisma/client";
import { z } from "zod";

import { EVENT_BY_KEY, EVENTS, type NotifyChannel } from "@/lib/notify-events";
import { renderTemplate } from "@/lib/templates";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import { renderEmail } from "./email-layout";
import { deliver } from "./engine";
import { companyVars, templatesFor } from "./templates";

type Actor = Pick<AuthUser, "id" | "permissions"> & { email?: string | null };
type Result = { ok: true; message?: string } | { ok: false; error: string };
const DENIED: Result = { ok: false, error: "Only owners can change notification templates." };

export async function listEventSettings() {
  return Promise.all(
    EVENTS.map(async (e) => ({
      key: e.key,
      label: e.label,
      description: e.description,
      audience: e.audience,
      channels: Object.entries(await templatesFor(e.key)).map(([channel, t]) => ({
        channel: channel as NotifyChannel,
        enabled: t.enabled,
        edited: t.edited,
      })),
    })),
  );
}

const saveSchema = z.object({
  event: z.string().refine((k) => EVENT_BY_KEY.has(k), "Unknown event"),
  channel: z.enum(["EMAIL", "SMS", "PUSH"]),
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().min(2, "Write the message").max(5000),
  enabled: z.boolean(),
});

async function upsertRow(
  event: string,
  channel: NotifyChannel,
  data: { subject?: string | null; body: string; enabled: boolean },
  userId: string,
) {
  const def = EVENT_BY_KEY.get(event)!;
  const existing = await db.messageTemplate.findFirst({
    where: { key: event, channel: channel as Channel, locale: "en-CA" },
  });
  if (existing)
    return db.messageTemplate.update({
      where: { id: existing.id },
      data: { subject: data.subject ?? null, body: data.body, enabled: data.enabled },
    });
  return db.messageTemplate.create({
    data: {
      key: event,
      channel: channel as Channel,
      name: def.label,
      subject: data.subject ?? null,
      body: data.body,
      enabled: data.enabled,
      createdById: userId,
    },
  });
}

export async function saveTemplate(user: Actor, raw: z.input<typeof saveSchema>): Promise<Result> {
  if (!can(user, "settings.manage")) return DENIED;
  const p = saveSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the template." };
  const d = p.data;
  if (!EVENT_BY_KEY.get(d.event)!.channels[d.channel])
    return { ok: false, error: "This event doesn't use that channel." };
  if (d.channel === "EMAIL" && !d.subject) return { ok: false, error: "Emails need a subject." };
  const before = (await templatesFor(d.event))[d.channel];
  await upsertRow(
    d.event,
    d.channel,
    { subject: d.channel === "SMS" ? null : (d.subject ?? null), body: d.body, enabled: d.enabled },
    user.id,
  );
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "MessageTemplate",
    entityId: null,
    before: {
      event: d.event,
      channel: d.channel,
      subject: before?.subject,
      body: before?.body,
      enabled: before?.enabled,
    },
    after: {
      event: d.event,
      channel: d.channel,
      subject: d.subject,
      body: d.body,
      enabled: d.enabled,
    },
  });
  return { ok: true, message: "Template saved. The next message uses it." };
}

export async function toggleChannel(
  user: Actor,
  event: string,
  channel: NotifyChannel,
  enabled: boolean,
): Promise<Result> {
  if (!can(user, "settings.manage")) return DENIED;
  const t = EVENT_BY_KEY.has(event) ? (await templatesFor(event))[channel] : undefined;
  if (!t) return { ok: false, error: "Unknown event or channel." };
  await upsertRow(event, channel, { subject: t.subject ?? null, body: t.body, enabled }, user.id);
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "MessageTemplate",
    entityId: null,
    after: { event, channel, enabled },
  });
  return {
    ok: true,
    message: `${EVENT_BY_KEY.get(event)!.label}: ${channel.toLowerCase()} ${enabled ? "on" : "off"}`,
  };
}

export async function resetTemplate(
  user: Actor,
  event: string,
  channel: NotifyChannel,
): Promise<Result> {
  if (!can(user, "settings.manage")) return DENIED;
  const d = EVENT_BY_KEY.get(event)?.channels[channel];
  if (!d) return { ok: false, error: "Unknown event or channel." };
  await upsertRow(
    event,
    channel,
    { subject: d.subject ?? null, body: d.body, enabled: true },
    user.id,
  );
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "MessageTemplate",
    entityId: null,
    after: { event, channel, reset: true },
  });
  return { ok: true, message: "Back to the default wording." };
}

/** Render with the event's sample data (what the editor shows). */
export async function previewTemplate(
  event: string,
  channel: NotifyChannel,
  subject: string,
  body: string,
) {
  const def = EVENT_BY_KEY.get(event);
  if (!def) return null;
  const vars = {
    company: await companyVars(),
    portalUrl: "https://app.example/account",
    ...def.sample,
    recipient: { firstName: "Priya", ...((def.sample.recipient as object) ?? {}) },
  };
  const s = renderTemplate(subject, vars);
  const b = renderTemplate(body, vars).trim();
  const cta = def.cta ? { label: def.cta.label, url: renderTemplate(def.cta.url, vars) } : null;
  if (channel !== "EMAIL")
    return {
      subject: s,
      text: b,
      html: null,
      segments: Math.max(1, Math.ceil(b.length / (b.length > 160 ? 153 : 160))),
    };
  const { html, text } = await renderEmail({ subject: s, body: b, cta, company: vars.company });
  return { subject: s, text, html, segments: 0 };
}

/** Send the edited (unsaved) template to yourself with sample data: email to your login, SMS to your staff phone. */
export async function sendTest(
  user: Actor,
  event: string,
  channel: NotifyChannel,
  subject: string,
  body: string,
): Promise<Result> {
  if (!can(user, "settings.manage")) return DENIED;
  const preview = await previewTemplate(event, channel, subject, body);
  if (!preview) return { ok: false, error: "Unknown event." };
  const me = await db.user.findUnique({
    where: { id: user.id },
    select: { email: true, staff: { select: { phone: true } } },
  });
  const to = channel === "EMAIL" ? me?.email : channel === "SMS" ? me?.staff?.phone : user.id;
  if (!to)
    return {
      ok: false,
      error:
        channel === "SMS"
          ? "Add a mobile number to your staff profile to receive test texts."
          : "No address for you.",
    };
  const def = EVENT_BY_KEY.get(event)!;
  const n = await db.notification.create({
    data: {
      channel: channel === "PUSH" ? "IN_APP" : channel,
      event: `test:${event}`,
      status: "QUEUED",
      userId: user.id,
      toAddress: channel === "PUSH" ? null : to,
      subject: `[Test] ${preview.subject}`.slice(0, 300),
      body:
        preview.text
          .split("\n\n")
          .slice(0, channel === "EMAIL" ? -2 : undefined)
          .join("\n\n") || preview.text,
      payload: {
        cta: def.cta ? { label: def.cta.label, url: "https://example.com" } : null,
        tag: "template-test",
      } as Prisma.InputJsonValue,
    },
  });
  const r = await deliver(n.id).catch((e: Error) => e.message);
  return r === "sent"
    ? { ok: true, message: `Test sent to ${channel === "PUSH" ? "your devices" : to}` }
    : { ok: false, error: typeof r === "string" ? `Not sent: ${r}` : "Not sent." };
}

const LOG_STATUSES = ["QUEUED", "SENT", "DELIVERED", "BOUNCED", "FAILED", "SUPPRESSED"] as const;
export type LogFilters = {
  status?: string;
  channel?: string;
  event?: string;
  q?: string;
  clientId?: string;
  staffId?: string;
};

export async function deliveryLog(f: LogFilters, take = 100) {
  const where: Prisma.NotificationWhereInput = {
    event: f.event ? f.event : { not: null },
    ...((LOG_STATUSES as readonly string[]).includes(f.status ?? "")
      ? { status: f.status as NotificationStatus }
      : {}),
    ...(f.channel === "EMAIL" || f.channel === "SMS"
      ? { channel: f.channel }
      : f.channel === "PUSH"
        ? { channel: "IN_APP" }
        : {}),
    ...(f.clientId ? { clientId: f.clientId } : {}),
    ...(f.staffId ? { staffId: f.staffId } : {}),
    ...(f.q
      ? {
          OR: [
            { toAddress: { contains: f.q, mode: "insensitive" } },
            { subject: { contains: f.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, counts] = await Promise.all([
    db.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        event: true,
        channel: true,
        status: true,
        toAddress: true,
        subject: true,
        body: true,
        error: true,
        scheduledFor: true,
        sentAt: true,
        deliveredAt: true,
        createdAt: true,
        attempts: true,
        clientId: true,
        staffId: true,
        entityType: true,
        entityId: true,
      },
    }),
    db.notification.groupBy({
      by: ["status"],
      where: { event: { not: null }, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
      _count: true,
    }),
  ]);
  return {
    rows,
    last7: Object.fromEntries(counts.map((c) => [c.status, c._count])) as Record<string, number>,
  };
}
export type LogRow = Awaited<ReturnType<typeof deliveryLog>>["rows"][number];
