/**
 * The notification engine. notify(event, recipients, data) → for every recipient × enabled channel:
 * resolve the address, check preferences/consent (client prefs, staff prefs, CASL opt-out in
 * sendSms), render the template (React email layout / plain-text SMS / push), apply SMS quiet hours,
 * and write one Notification row (QUEUED; SUPPRESSED rows record why something wasn't sent). Rows are
 * delivered by BullMQ "notify.deliver" (5 attempts, exponential backoff) or inline (dev/test, see
 * NOTIFY_DELIVERY); scheduled rows wait for their time; the worker sweep catches anything missed.
 * Postmark/Twilio status webhooks move SENT → DELIVERED / BOUNCED / FAILED.
 */
import "server-only";

import type { Channel, Prisma } from "@prisma/client";

import { env } from "@/env";
import { EVENT_BY_KEY, type NotifyChannel } from "@/lib/notify-events";
import {
  clientAllows,
  DEFAULT_QUIET,
  smsSendTime,
  userAllows,
  type QuietHours,
} from "@/lib/notify-rules";
import { renderTemplate } from "@/lib/templates";
import type { Permission } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { sendEmail, type EmailAttachment } from "@/server/integrations/email";
import { sendPush } from "@/server/integrations/push";
import { sendSms, toE164 } from "@/server/integrations/sms";
import { enqueue } from "@/server/jobs/queues";

import { renderEmail } from "./email-layout";
import { companyVars, templatesFor } from "./templates";

export type Recipient =
  | { client: string; billing?: boolean }
  | { contact: string }
  | { staff: string }
  | { user: string }
  | { office: Permission }
  | {
      email?: string | null;
      phone?: string | null;
      name?: string | null;
      clientId?: string | null;
    };

export type NotifyOptions = {
  /** Linked record (bell link, timelines) */
  entity?: { type: string; id: string };
  /** One message per event + this key + channel + address (reminders, sweeps, retries) */
  dedupe?: string;
  /** Send later (rating request 2 h after completion); SMS quiet hours apply on top */
  sendAt?: Date;
  attachments?: EmailAttachment[];
  /** Push link for staff ("/staff/schedule") */
  href?: string;
  /** Only these channels this time (e.g. dunning reminders with SMS turned off) */
  channels?: NotifyChannel[];
  now?: Date;
};

type Target = {
  channel: NotifyChannel;
  address: string | null;
  userId?: string | null;
  clientId?: string | null;
  staffId?: string | null;
  firstName: string;
  allowed: boolean;
  reason?: string;
};
export const MAX_ATTEMPTS = 5;
const inline = () =>
  (process.env.NOTIFY_DELIVERY ?? (env.NODE_ENV === "production" ? "queue" : "inline")) ===
  "inline";

async function quietHours(): Promise<QuietHours> {
  const v = (await db.setting.findUnique({ where: { key: "notifications.quietHours" } }))?.value as
    Partial<QuietHours> | undefined;
  return { start: v?.start ?? DEFAULT_QUIET.start, end: v?.end ?? DEFAULT_QUIET.end };
}

async function officeEmail() {
  return (
    (
      ((await db.setting.findUnique({ where: { key: "notifications.officeEmail" } }))?.value ??
        {}) as { email?: string }
    ).email ?? null
  );
}

/** Recipient → one target per channel (address + whether preferences allow it). */
async function resolve(
  r: Recipient,
  channels: NotifyChannel[],
  event: string,
  group: string | undefined,
): Promise<Target[]> {
  const out: Target[] = [];
  const contactTargets = (c: {
    id: string;
    clientId: string;
    firstName: string;
    email: string | null;
    phone: string | null;
    userId: string | null;
    notifyEmail: boolean;
    notifySms: boolean;
    notificationPrefs: unknown;
  }) => {
    for (const ch of channels) {
      if (ch === "PUSH") continue; // clients get email/SMS
      const address = ch === "EMAIL" ? c.email : toE164(c.phone ?? "");
      out.push({
        channel: ch,
        address,
        userId: c.userId,
        clientId: c.clientId,
        firstName: c.firstName,
        allowed: Boolean(address) && clientAllows(c, ch, group),
        reason: !address
          ? `No ${ch === "EMAIL" ? "email" : "mobile number"}`
          : "Turned off in their notification settings",
      });
    }
  };
  if ("client" in r) {
    const contacts = await db.contact.findMany({
      where: {
        clientId: r.client,
        deletedAt: null,
        OR: [{ isPrimary: true }, ...(r.billing ? [{ isBilling: true }] : [])],
      },
      orderBy: [{ isBilling: "desc" }, { isPrimary: "desc" }],
    });
    const pool =
      r.billing && contacts.some((c) => c.isBilling)
        ? contacts.filter((c) => c.isBilling)
        : contacts.filter((c) => c.isPrimary);
    if (pool.length) pool.forEach(contactTargets);
    else {
      const client = await db.client.findUnique({
        where: { id: r.client },
        select: { email: true, phone: true, displayName: true },
      });
      if (client)
        contactTargets({
          id: "",
          clientId: r.client,
          firstName: client.displayName.split(" ")[0] ?? "there",
          email: client.email,
          phone: client.phone,
          userId: null,
          notifyEmail: true,
          notifySms: true,
          notificationPrefs: null,
        });
    }
  } else if ("contact" in r) {
    const c = await db.contact.findUnique({ where: { id: r.contact } });
    if (c && !c.deletedAt) contactTargets(c);
  } else if ("staff" in r) {
    const s = await db.staff.findUnique({
      where: { id: r.staff },
      select: {
        id: true,
        firstName: true,
        preferredName: true,
        phone: true,
        user: { select: { id: true, email: true, status: true, notificationPrefs: true } },
      },
    });
    if (s && s.user.status !== "DEACTIVATED") {
      for (const ch of channels) {
        const address =
          ch === "EMAIL" ? s.user.email : ch === "SMS" ? toE164(s.phone ?? "") : s.user.id;
        out.push({
          channel: ch,
          address,
          userId: s.user.id,
          staffId: s.id,
          firstName: s.preferredName ?? s.firstName,
          allowed: Boolean(address) && userAllows(s.user.notificationPrefs, event, ch),
          reason: !address ? "No address" : "Turned off in their settings",
        });
      }
    }
  } else if ("user" in r) {
    const u = await db.user.findUnique({
      where: { id: r.user },
      select: {
        id: true,
        email: true,
        name: true,
        notificationPrefs: true,
        staff: { select: { id: true, phone: true } },
      },
    });
    if (u)
      for (const ch of channels) {
        const address =
          ch === "EMAIL" ? u.email : ch === "SMS" ? toE164(u.staff?.phone ?? "") : u.id;
        out.push({
          channel: ch,
          address,
          userId: u.id,
          staffId: u.staff?.id,
          firstName: u.name?.split(" ")[0] ?? "there",
          allowed: Boolean(address) && userAllows(u.notificationPrefs, event, ch),
          reason: "Turned off in their settings",
        });
      }
  } else if ("office" in r) {
    if (channels.includes("EMAIL")) {
      const email = await officeEmail();
      out.push({
        channel: "EMAIL",
        address: email,
        firstName: "team",
        allowed: Boolean(email),
        reason: "No office email in Settings",
      });
    }
    if (channels.includes("PUSH")) {
      const users = await db.user.findMany({
        where: {
          status: "ACTIVE",
          deletedAt: null,
          AND: [
            {
              roles: {
                some: { role: { permissions: { some: { permission: { key: r.office } } } } },
              },
            },
            {
              roles: {
                some: { role: { permissions: { some: { permission: { key: "admin.access" } } } } },
              },
            },
          ],
        },
        select: { id: true, name: true, notificationPrefs: true },
      });
      for (const u of users)
        out.push({
          channel: "PUSH",
          address: u.id,
          userId: u.id,
          firstName: u.name?.split(" ")[0] ?? "there",
          allowed: userAllows(u.notificationPrefs, event, "PUSH"),
          reason: "Turned off in their settings",
        });
    }
  } else {
    for (const ch of channels) {
      const address =
        ch === "EMAIL" ? (r.email ?? null) : ch === "SMS" ? toE164(r.phone ?? "") : null;
      if (address)
        out.push({
          channel: ch,
          address,
          clientId: r.clientId ?? null,
          firstName: r.name?.split(" ")[0] ?? "there",
          allowed: true,
        });
    }
  }
  return out;
}

const dbChannel = (c: NotifyChannel): Channel => (c === "PUSH" ? "IN_APP" : c);

/** Fan out one event. Returns the Notification ids created (suppressed ones included). */
export async function notify(
  event: string,
  recipients: Recipient | Recipient[],
  data: Record<string, unknown>,
  opts: NotifyOptions = {},
): Promise<string[]> {
  const def = EVENT_BY_KEY.get(event);
  if (!def) throw new Error(`Unknown notification event: ${event}`);
  const now = opts.now ?? new Date();
  const [templates, company, quiet] = await Promise.all([
    templatesFor(event),
    companyVars(),
    quietHours(),
  ]);
  const channels = (Object.keys(templates) as NotifyChannel[]).filter(
    (c) => templates[c]!.enabled && (!opts.channels || opts.channels.includes(c)),
  );
  if (!channels.length) return [];
  const vars = { company, portalUrl: `${env.NEXT_PUBLIC_APP_URL}/account`, ...data };
  const ids: string[] = [];
  for (const r of Array.isArray(recipients) ? recipients : [recipients]) {
    for (const t of await resolve(r, channels, event, def.prefGroup)) {
      const tpl = templates[t.channel]!;
      const v = {
        ...vars,
        recipient: { firstName: t.firstName, ...((data.recipient as object | undefined) ?? {}) },
      };
      const subject = tpl.subject ? renderTemplate(tpl.subject, v) : null;
      const body = renderTemplate(tpl.body, v).trim();
      const cta = def.cta ? { label: def.cta.label, url: renderTemplate(def.cta.url, v) } : null;
      const base = opts.sendAt && opts.sendAt > now ? opts.sendAt : now;
      const exempt = Boolean(
        def.quietExemptSameDay && (data.job as { isToday?: boolean } | undefined)?.isToday,
      );
      const sendAt = t.channel === "SMS" ? smsSendTime(base, quiet, exempt) : base;
      const row: Prisma.NotificationUncheckedCreateInput = {
        channel: dbChannel(t.channel),
        event,
        status: t.allowed ? "QUEUED" : "SUPPRESSED",
        userId: t.userId ?? null,
        clientId: t.clientId ?? null,
        staffId: t.staffId ?? null,
        toAddress: t.channel === "PUSH" ? null : t.address,
        subject: subject?.slice(0, 300) ?? null,
        body: body.slice(0, 5000),
        entityType: opts.entity?.type ?? null,
        entityId: opts.entity?.id ?? null,
        scheduledFor: sendAt > now ? sendAt : null,
        error: t.allowed ? null : (t.reason ?? null),
        dedupeKey: opts.dedupe
          ? `${event}:${opts.dedupe}:${t.channel}:${t.address ?? t.userId ?? "none"}`.slice(0, 300)
          : null,
        payload: {
          cta,
          href: opts.href ?? null,
          attachments: opts.attachments ?? null,
          tag: event.replace(/\./g, "-"),
        } as Prisma.InputJsonValue,
      };
      try {
        const n = await db.notification.create({ data: row, select: { id: true } });
        ids.push(n.id);
        if (t.allowed) await dispatch(n.id, sendAt, now);
      } catch (err) {
        if ((err as { code?: string }).code === "P2002") continue; // already sent for this dedupe key
        throw err;
      }
    }
  }
  return ids;
}

/** Deliver now (inline mode) or hand to BullMQ; future messages are delayed jobs (and the sweep). */
async function dispatch(id: string, at: Date, now: Date) {
  const delay = at.getTime() - now.getTime();
  if (delay > 1000 || !inline()) {
    await enqueue(
      "notify.deliver",
      { notificationId: id },
      {
        jobId: `notify-${id}`,
        delay: Math.max(0, delay),
        attempts: MAX_ATTEMPTS,
        backoff: { type: "exponential", delay: 60_000 },
      },
    );
    return;
  }
  try {
    await deliver(id, now);
  } catch {
    await enqueue(
      "notify.deliver",
      { notificationId: id },
      {
        jobId: `notify-${id}-retry`,
        delay: 60_000,
        attempts: MAX_ATTEMPTS - 1,
        backoff: { type: "exponential", delay: 60_000 },
      },
    );
  }
}

/** CASL commercial email: unsubscribe link + RFC 8058 headers, or "withdrawn" when the person opted out. */
async function commercialEmail(
  to: string,
): Promise<"withdrawn" | { url: string; headers: Record<string, string> }> {
  const { marketingWithdrawn, oneClickUrl, unsubscribeUrl } =
    await import("@/server/services/marketing/consent");
  if (await marketingWithdrawn(to)) return "withdrawn";
  const contact = await db.contact.findFirst({
    where: { email: { equals: to, mode: "insensitive" }, deletedAt: null },
    select: { id: true },
  });
  if (!contact) return { url: `${env.NEXT_PUBLIC_APP_URL}/account/profile`, headers: {} };
  return {
    url: unsubscribeUrl(contact.id),
    headers: {
      "List-Unsubscribe": `<${oneClickUrl(contact.id)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

/** Send one queued message. Throws on a transient failure so BullMQ retries; gives up after MAX_ATTEMPTS. */
export async function deliver(
  id: string,
  now = new Date(),
): Promise<"sent" | "suppressed" | "skipped" | "not_due" | "failed"> {
  const n = await db.notification.findUnique({ where: { id } });
  if (!n || n.status !== "QUEUED") return "skipped";
  if (n.scheduledFor && n.scheduledFor.getTime() > now.getTime() + 1000) return "not_due";
  const claim = await db.notification.updateMany({
    where: { id, status: "QUEUED", attempts: n.attempts },
    data: { attempts: { increment: 1 } },
  });
  if (!claim.count) return "skipped"; // another worker has it
  const p = (n.payload ?? {}) as {
    cta?: { label: string; url: string } | null;
    href?: string | null;
    attachments?: EmailAttachment[] | null;
    tag?: string;
  };
  try {
    let providerMessageId: string | null = null;
    let suppressed = false;
    if (n.channel === "EMAIL") {
      const company = await companyVars();
      const casl = EVENT_BY_KEY.get(n.event ?? "")?.commercial
        ? await commercialEmail(n.toAddress!)
        : null;
      if (casl === "withdrawn") {
        await db.notification.update({
          where: { id },
          data: { status: "SUPPRESSED", error: "Unsubscribed from marketing email (CASL)" },
        });
        return "suppressed";
      }
      const { html, text } = await renderEmail({
        subject: n.subject ?? "",
        body: n.body,
        cta: p.cta,
        company,
        ...(casl
          ? {
              unsubscribeUrl: casl.url,
              footer:
                env.BUSINESS_MAILING_ADDRESS ||
                "Veraset Cleaning Services, Sudbury, ON P3B 2Z3, Canada",
            }
          : {}),
      });
      providerMessageId = (
        await sendEmail({
          to: n.toAddress!,
          subject: n.subject ?? company.name,
          html,
          text,
          tag: p.tag,
          attachments: p.attachments ?? undefined,
          ...(casl ? { headers: casl.headers } : {}),
        })
      ).messageId;
    } else if (n.channel === "SMS") {
      const r = await sendSms({ to: n.toAddress!, body: n.body, tag: p.tag });
      suppressed = r.status === "suppressed";
      providerMessageId = r.sid;
    } else if (n.userId) {
      await sendPush(n.userId, {
        title: n.subject ?? "Veraset",
        body: n.body,
        url:
          p.href ??
          (n.entityType && n.entityId
            ? (await import("@/server/services/notifications")).hrefFor(n.entityType, n.entityId)
            : null) ??
          "/",
      });
    }
    await db.notification.update({
      where: { id },
      data: suppressed
        ? { status: "SUPPRESSED", error: "Number opted out (STOP)" }
        : { status: "SENT", sentAt: now, providerMessageId, error: null },
    });
    return suppressed ? "suppressed" : "sent";
  } catch (err) {
    const attempts = n.attempts + 1;
    const final = attempts >= MAX_ATTEMPTS;
    await db.notification.update({
      where: { id },
      data: { status: final ? "FAILED" : "QUEUED", error: (err as Error).message.slice(0, 500) },
    });
    if (final) return "failed";
    throw err;
  }
}

/** Worker (every minute): deliver due scheduled messages and anything stuck in the queue. */
export async function sweepNotifications(now = new Date(), limit = 200) {
  const due = await db.notification.findMany({
    where: {
      status: "QUEUED",
      attempts: { lt: MAX_ATTEMPTS },
      OR: [
        { scheduledFor: { lte: now } },
        { scheduledFor: null, updatedAt: { lt: new Date(now.getTime() - 2 * 60_000) } },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });
  let sent = 0;
  for (const d of due) {
    try {
      if ((await deliver(d.id, now)) === "sent") sent++;
    } catch {
      /* stays QUEUED; retried next sweep */
    }
  }
  return { due: due.length, sent };
}
