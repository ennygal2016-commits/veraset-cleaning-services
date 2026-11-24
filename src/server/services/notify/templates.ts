/**
 * Templates per event + channel: the MessageTemplate row (edited in Settings → Notifications) or the
 * registry default. A row with enabled = false switches that channel of the event off.
 */
import "server-only";

import type { Channel } from "@prisma/client";

import { EVENT_BY_KEY, type DefaultTemplate, type NotifyChannel } from "@/lib/notify-events";
import { db } from "@/server/db";

export type ResolvedTemplate = DefaultTemplate & { enabled: boolean; edited: boolean };

export async function templatesFor(
  event: string,
): Promise<Partial<Record<NotifyChannel, ResolvedTemplate>>> {
  const def = EVENT_BY_KEY.get(event);
  if (!def) throw new Error(`Unknown notification event: ${event}`);
  const rows = await db.messageTemplate.findMany({
    where: { key: event, locale: "en-CA" },
    select: { channel: true, subject: true, body: true, enabled: true },
  });
  const out: Partial<Record<NotifyChannel, ResolvedTemplate>> = {};
  for (const [channel, d] of Object.entries(def.channels) as [NotifyChannel, DefaultTemplate][]) {
    const row = rows.find((r) => r.channel === (channel as Channel));
    out[channel] = row
      ? {
          subject: row.subject ?? d.subject,
          body: row.body,
          enabled: row.enabled,
          edited: row.body !== d.body || (row.subject ?? undefined) !== d.subject,
        }
      : { ...d, enabled: true, edited: false };
  }
  return out;
}

/** Company details every template can use ({{company.name}} …). */
export async function companyVars() {
  const v = ((await db.setting.findUnique({ where: { key: "company.profile" } }))?.value ?? {}) as {
    name?: string;
    phone?: string;
    email?: string;
  };
  return {
    name: v.name ?? "Veraset Cleaning Services",
    phone: v.phone ?? "",
    email: v.email ?? "",
  };
}
