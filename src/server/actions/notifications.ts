"use server";

/** Settings → Notifications and Webhooks actions (settings.manage; zod in the services). */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { NotifyChannel } from "@/lib/notify-events";
import { requirePermission } from "@/server/auth/current-user";
import {
  previewTemplate,
  resetTemplate,
  saveTemplate,
  sendTest,
  toggleChannel,
} from "@/server/services/notify/admin";
import {
  deleteEndpoint,
  retryDelivery,
  rotateSecret,
  saveEndpoint,
  sendTestEvent,
  type endpointSchema,
} from "@/server/services/notify/webhooks-out";
import { uuidArg } from "@/lib/validation/args";
import { logAudit } from "@/server/services/audit";

const channel = z.enum(["EMAIL", "SMS", "PUSH"]);
const text = z.string().max(5000);
const done = <R extends { ok: boolean }>(r: R, path = "/admin/settings/notifications") => {
  if (r.ok) revalidatePath(path, "layout");
  return r;
};

export async function saveTemplateAction(input: {
  event: string;
  channel: NotifyChannel;
  subject?: string;
  body: string;
  enabled: boolean;
}) {
  const user = await requirePermission("settings.manage");
  return done(await saveTemplate(user, input));
}
export async function toggleChannelAction(event: string, ch: NotifyChannel, enabled: boolean) {
  const user = await requirePermission("settings.manage");
  if (!channel.safeParse(ch).success) return { ok: false as const, error: "Unknown channel" };
  return done(await toggleChannel(user, String(event), ch, Boolean(enabled)));
}
export async function resetTemplateAction(event: string, ch: NotifyChannel) {
  const user = await requirePermission("settings.manage");
  if (!channel.safeParse(ch).success) return { ok: false as const, error: "Unknown channel" };
  return done(await resetTemplate(user, String(event), ch));
}
export async function previewTemplateAction(
  event: string,
  ch: NotifyChannel,
  subject: string,
  body: string,
) {
  await requirePermission("settings.view");
  const p = z.object({ ch: channel, subject: text, body: text }).safeParse({ ch, subject, body });
  if (!p.success) return null;
  return previewTemplate(String(event), p.data.ch, p.data.subject, p.data.body);
}
export async function sendTestAction(
  event: string,
  ch: NotifyChannel,
  subject: string,
  body: string,
) {
  const user = await requirePermission("settings.manage");
  const p = z.object({ ch: channel, subject: text, body: text }).safeParse({ ch, subject, body });
  if (!p.success) return { ok: false as const, error: "Check the template." };
  return sendTest(user, String(event), p.data.ch, p.data.subject, p.data.body);
}

export async function saveWebhookAction(input: z.input<typeof endpointSchema>) {
  const user = await requirePermission("settings.manage");
  return done(await saveEndpoint(user, input), "/admin/settings/webhooks");
}
export async function rotateWebhookSecretAction(id: string) {
  const user = await requirePermission("settings.manage");
  return done(await rotateSecret(user, uuidArg(id)), "/admin/settings/webhooks");
}
export async function deleteWebhookAction(id: string) {
  const user = await requirePermission("settings.manage");
  return done(await deleteEndpoint(user, uuidArg(id)), "/admin/settings/webhooks");
}
export async function retryWebhookDeliveryAction(id: string) {
  const user = await requirePermission("settings.manage");
  const r = await retryDelivery(user, uuidArg(id));
  await logAudit({
    actor: user,
    action: "UPDATE",
    entity: "WebhookDelivery",
    entityId: uuidArg(id),
    reason: "Manual retry",
  });
  return done(r, "/admin/settings/webhooks");
}
export async function testWebhookAction(id: string) {
  const user = await requirePermission("settings.manage");
  return done(await sendTestEvent(user, uuidArg(id)), "/admin/settings/webhooks");
}
