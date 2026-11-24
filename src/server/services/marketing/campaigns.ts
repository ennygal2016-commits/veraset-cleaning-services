/**
 * Email campaigns. Audience = segment rules ∩ marketing consent (segments.ts). Sending snapshots the
 * recipients, then delivers in batches; each recipient's consent is re-checked at send time, so an
 * unsubscribe that lands mid-send is honoured (SKIPPED "unsubscribed"). Every email carries a visible
 * unsubscribe link, List-Unsubscribe + List-Unsubscribe-Post (RFC 8058 one-click) and the CASL
 * mailing address. Mailchimp/Brevo channels push the consented audience instead of sending.
 */
import "server-only";

import { z } from "zod";

import { env } from "@/env";
import { parseRules } from "@/lib/marketing/segments";
import { renderTemplate } from "@/lib/templates";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { logAudit } from "@/server/services/audit";
import { renderEmail } from "@/server/services/notify/email-layout";
import { companyVars } from "@/server/services/notify/templates";

import { syncAudience } from "./audience-sync";
import { hasMarketingConsent, oneClickUrl, unsubscribeUrl } from "./consent";
import { resolveAudience } from "./segments";

type Actor = { id: string };
const inline = () =>
  (process.env.NOTIFY_DELIVERY ?? (env.NODE_ENV === "production" ? "queue" : "inline")) ===
  "inline";

export const campaignSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Name the campaign").max(120),
  subject: z.string().trim().min(2, "Add a subject line").max(150),
  preheader: z.string().trim().max(150).optional().default(""),
  body: z.string().trim().min(10, "Write the email").max(20_000),
  ctaLabel: z.string().trim().max(40).optional().default(""),
  ctaUrl: z
    .union([
      z.literal(""),
      z
        .string()
        .trim()
        .regex(/^(https:\/\/|\/)/, "Links start with / or https://")
        .max(500),
    ])
    .optional()
    .default(""),
  channel: z.enum(["EMAIL", "MAILCHIMP", "BREVO"]).default("EMAIL"),
  segmentId: z
    .union([z.literal(""), z.uuid()])
    .optional()
    .default(""),
  rules: z.unknown(),
});
export type CampaignInput = z.input<typeof campaignSchema>;

export async function saveCampaign(actor: Actor, raw: CampaignInput) {
  const parsed = campaignSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Check the campaign." };
  const d = parsed.data;
  if (d.id) {
    const existing = await db.campaign.findFirst({
      where: { id: d.id, deletedAt: null },
      select: { status: true },
    });
    if (!existing) return { ok: false as const, error: "Campaign not found." };
    if (!["DRAFT", "SCHEDULED"].includes(existing.status))
      return { ok: false as const, error: "Sent campaigns can't be edited. Duplicate it instead." };
  }
  const data = {
    name: d.name,
    subject: d.subject,
    preheader: d.preheader || null,
    body: d.body,
    ctaLabel: d.ctaLabel || null,
    ctaUrl: d.ctaUrl || null,
    channel: d.channel,
    segmentId: d.segmentId || null,
    rules: parseRules(d.rules),
  };
  const c = d.id
    ? await db.campaign.update({ where: { id: d.id }, data })
    : await db.campaign.create({ data: { ...data, createdById: actor.id } });
  await logAudit({
    actor,
    action: d.id ? "UPDATE" : "CREATE",
    entity: "Campaign",
    entityId: c.id,
    after: { name: c.name, channel: c.channel, rules: data.rules },
  });
  return { ok: true as const, id: c.id };
}

/** CASL: sender's mailing address (env; defaults also when env validation is skipped). */
const mailingAddress = () =>
  env.BUSINESS_MAILING_ADDRESS || "Veraset Cleaning Services, Sudbury, ON P3B 2Z3, Canada";

const absolute = (url: string) => (url.startsWith("/") ? `${env.NEXT_PUBLIC_APP_URL}${url}` : url);

/** Personalised HTML/text for one recipient (also used by "Send test to me" and the preview). */
export async function renderCampaignEmail(
  c: {
    subject: string;
    preheader: string | null;
    body: string;
    ctaLabel: string | null;
    ctaUrl: string | null;
  },
  to: { firstName?: string | null; contactId?: string | null },
) {
  const company = await companyVars();
  const vars = { contact: { firstName: to.firstName || "there" }, company };
  const subject = renderTemplate(c.subject, vars);
  const unsub = to.contactId
    ? unsubscribeUrl(to.contactId)
    : `${env.NEXT_PUBLIC_APP_URL}/account/profile`;
  const { html, text } = await renderEmail({
    subject,
    body: renderTemplate(c.body, vars),
    cta: c.ctaLabel && c.ctaUrl ? { label: c.ctaLabel, url: absolute(c.ctaUrl) } : null,
    company,
    preheader: c.preheader ?? undefined,
    footer: `You're receiving this because you agreed to hear from ${company.name}. ${mailingAddress()}`,
    unsubscribeUrl: unsub,
  });
  return {
    subject,
    html,
    text,
    headers: to.contactId
      ? {
          "List-Unsubscribe": `<${oneClickUrl(to.contactId)}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
      : undefined,
  };
}

export async function sendTestCampaign(
  actor: Actor & { email: string; name?: string | null },
  id: string,
) {
  const c = await db.campaign.findFirst({ where: { id, deletedAt: null } });
  if (!c) return { ok: false as const, error: "Campaign not found." };
  const m = await renderCampaignEmail(c, { firstName: actor.name?.split(" ")[0] ?? "there" });
  await sendEmail({
    to: actor.email,
    subject: `[Test] ${m.subject}`,
    html: m.html,
    text: m.text,
    tag: "campaign-test",
  });
  return { ok: true as const };
}

/** Snapshot recipients and start sending (or schedule for later). Mailchimp/Brevo: push the audience. */
export async function launchCampaign(
  actor: Actor | null,
  id: string,
  opts: { at?: Date | null; now?: Date } = {},
) {
  const now = opts.now ?? new Date();
  const c = await db.campaign.findFirst({ where: { id, deletedAt: null } });
  if (!c) return { ok: false as const, error: "Campaign not found." };
  if (!["DRAFT", "SCHEDULED"].includes(c.status))
    return { ok: false as const, error: "This campaign was already sent." };
  if (opts.at && opts.at.getTime() > now.getTime() + 60_000) {
    await db.campaign.update({
      where: { id },
      data: { status: "SCHEDULED", scheduledAt: opts.at },
    });
    await logAudit({
      actor,
      action: "UPDATE",
      entity: "Campaign",
      entityId: id,
      after: { status: "SCHEDULED", scheduledAt: opts.at },
    });
    return { ok: true as const, status: "SCHEDULED" as const, count: 0 };
  }
  const members = await resolveAudience(c.rules, now);
  if (!members.length)
    return { ok: false as const, error: "No one in this audience has agreed to marketing email." };

  if (c.channel !== "EMAIL") {
    const tag = `brightnest-${c.name}`.slice(0, 100);
    try {
      const n = await syncAudience(
        c.channel,
        members.map((m) => ({ email: m.email, firstName: m.firstName, lastName: m.lastName })),
        tag,
      );
      await db.campaign.update({
        where: { id },
        data: { status: "SYNCED", sentAt: now, recipientCount: n, externalRef: tag },
      });
      await logAudit({
        actor,
        action: "UPDATE",
        entity: "Campaign",
        entityId: id,
        after: { status: "SYNCED", provider: c.channel, members: n },
      });
      return { ok: true as const, status: "SYNCED" as const, count: n };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  }

  const claimed = await db.campaign.updateMany({
    where: { id, status: { in: ["DRAFT", "SCHEDULED"] } },
    data: { status: "SENDING", recipientCount: members.length, scheduledAt: null },
  });
  if (!claimed.count) return { ok: false as const, error: "This campaign is already sending." };
  await db.campaignRecipient.createMany({
    data: members.map((m) => ({
      campaignId: id,
      contactId: m.contactId,
      clientId: m.clientId,
      email: m.email,
      firstName: m.firstName,
    })),
    skipDuplicates: true,
  });
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Campaign",
    entityId: id,
    after: { status: "SENDING", recipients: members.length },
  });
  if (inline()) await deliverCampaign(id);
  else
    await (
      await import("@/server/jobs/queues")
    ).enqueue("campaign.deliver", { campaignId: id }, { jobId: `campaign-${id}-${Date.now()}` });
  return { ok: true as const, status: "SENDING" as const, count: members.length };
}

/** Sends queued recipients in batches until none are left, then marks the campaign SENT. */
export async function deliverCampaign(
  id: string,
  opts: { batch?: number; maxBatches?: number } = {},
) {
  const c = await db.campaign.findUnique({ where: { id } });
  if (!c || c.status !== "SENDING") return { done: true, sent: 0 };
  let sent = 0;
  for (let b = 0; b < (opts.maxBatches ?? 1000); b++) {
    const batch = await db.campaignRecipient.findMany({
      where: { campaignId: id, status: "QUEUED" },
      take: opts.batch ?? 50,
      orderBy: { createdAt: "asc" },
    });
    if (!batch.length) break;
    for (const r of batch) {
      const contact = r.contactId
        ? await db.contact.findUnique({
            where: { id: r.contactId },
            select: { marketingEmail: true, deletedAt: true },
          })
        : null;
      const consented =
        Boolean(contact && !contact.deletedAt && contact.marketingEmail) &&
        (await hasMarketingConsent(r.email));
      if (!consented) {
        await db.campaignRecipient.updateMany({
          where: { id: r.id, status: "QUEUED" },
          data: { status: "SKIPPED", skipReason: "unsubscribed" },
        });
        continue;
      }
      // Claim before sending: a crashed batch never sends the same person twice.
      const claim = await db.campaignRecipient.updateMany({
        where: { id: r.id, status: "QUEUED" },
        data: { status: "SENT", sentAt: new Date() },
      });
      if (!claim.count) continue;
      try {
        const m = await renderCampaignEmail(c, { firstName: r.firstName, contactId: r.contactId });
        const res = await sendEmail({
          to: r.email,
          subject: m.subject,
          html: m.html,
          text: m.text,
          tag: "campaign",
          headers: m.headers,
          stream: "broadcast",
        });
        await db.campaignRecipient.update({
          where: { id: r.id },
          data: { messageId: res.messageId },
        });
        sent++;
      } catch (err) {
        await db.campaignRecipient.update({
          where: { id: r.id },
          data: { status: "FAILED", skipReason: (err as Error).message.slice(0, 200) },
        });
      }
    }
  }
  const counts = await db.campaignRecipient.groupBy({
    by: ["status"],
    where: { campaignId: id },
    _count: true,
  });
  const n = (s: string) => counts.find((x) => x.status === s)?._count ?? 0;
  const done = n("QUEUED") === 0;
  await db.campaign.update({
    where: { id },
    data: {
      sentCount: n("SENT"),
      skippedCount: n("SKIPPED"),
      failedCount: n("FAILED"),
      ...(done ? { status: "SENT", sentAt: new Date() } : {}),
    },
  });
  return { done, sent };
}

/** Worker tick: launch due scheduled campaigns and resume any SENDING ones (after a restart). */
export async function dispatchCampaigns(now = new Date()) {
  const due = await db.campaign.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: now }, deletedAt: null },
    select: { id: true },
  });
  for (const c of due)
    await launchCampaign(null, c.id, { now }).catch((err: Error) =>
      console.error(`[campaigns] launch ${c.id}: ${err.message}`),
    );
  const sending = await db.campaign.findMany({
    where: { status: "SENDING" },
    select: { id: true },
  });
  for (const c of sending) await deliverCampaign(c.id, { maxBatches: 20 });
  return { launched: due.length, resumed: sending.length };
}

export async function cancelCampaign(actor: Actor, id: string) {
  const { count } = await db.campaign.updateMany({
    where: { id, status: { in: ["DRAFT", "SCHEDULED"] } },
    data: { status: "CANCELLED", scheduledAt: null },
  });
  if (!count)
    return { ok: false as const, error: "Only drafts and scheduled campaigns can be cancelled." };
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Campaign",
    entityId: id,
    after: { status: "CANCELLED" },
  });
  return { ok: true as const };
}

export async function duplicateCampaign(actor: Actor, id: string) {
  const c = await db.campaign.findFirst({ where: { id, deletedAt: null } });
  if (!c) return { ok: false as const, error: "Campaign not found." };
  const copy = await db.campaign.create({
    data: {
      name: `${c.name} (copy)`.slice(0, 120),
      subject: c.subject,
      preheader: c.preheader,
      body: c.body,
      ctaLabel: c.ctaLabel,
      ctaUrl: c.ctaUrl,
      channel: c.channel,
      segmentId: c.segmentId,
      rules: c.rules ?? {},
      createdById: actor.id,
    },
  });
  await logAudit({
    actor,
    action: "CREATE",
    entity: "Campaign",
    entityId: copy.id,
    after: { duplicateOf: id },
  });
  return { ok: true as const, id: copy.id };
}
