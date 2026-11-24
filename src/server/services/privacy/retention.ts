/**
 * Data retention (PIPEDA principle 5: keep personal information only as long as needed).
 * Worker "privacy.retention" runs daily; the policy is Setting "retention" (Settings → Policies).
 *
 *  - job photos older than N months: storage objects + rows deleted (kept while an incident or
 *    insurance claim they document is still open)
 *  - message log (Notification rows: email/SMS bodies + addresses) older than N months: deleted
 *  - webhook payloads (inbound WebhookEvent, outgoing WebhookDelivery) older than N days: deleted
 *  - abandoned-booking leads never converted, older than N months: personal fields wiped
 *  - website chat transcripts from unknown visitors, resolved > N months ago: bodies wiped
 *  - audit log older than N years: deleted (trigger opt-in, see migration 20261119100000)
 *  - always: expired sessions, used/expired password-reset and magic-link tokens, old sync receipts
 *
 * Batches of 500, idempotent, one audit row per run with the counts.
 */
import "server-only";

import {
  photoHeldByIncident,
  REMOVED,
  retentionCutoffs,
  type Cutoffs,
} from "@/lib/privacy/retention";
import { db } from "@/server/db";
import { deleteObjects } from "@/server/integrations/storage";
import { logAudit } from "@/server/services/audit";
import { readSetting } from "@/server/services/settings/store";

const BATCH = 500;
export type RetentionCounts = Record<string, number>;

async function photos(cutoff: Date | null): Promise<number> {
  if (!cutoff) return 0;
  let total = 0;
  for (;;) {
    const rows = await db.jobPhoto.findMany({
      where: { createdAt: { lt: cutoff } },
      select: {
        id: true,
        storageKey: true,
        incident: { select: { status: true, claimStatus: true } },
      },
      take: BATCH,
      orderBy: { createdAt: "asc" },
      skip: 0,
    });
    const doomed = rows.filter((r) => !photoHeldByIncident(r.incident));
    if (!doomed.length) return total;
    await deleteObjects(doomed.map((r) => r.storageKey));
    await db.jobPhoto.deleteMany({ where: { id: { in: doomed.map((r) => r.id) } } });
    total += doomed.length;
    if (rows.length < BATCH) return total;
  }
}

async function chats(cutoff: Date | null): Promise<number> {
  if (!cutoff) return 0;
  const tickets = await db.ticket.findMany({
    where: {
      channel: "CHAT",
      clientId: null,
      status: { in: ["RESOLVED", "CLOSED"] },
      resolvedAt: { lt: cutoff },
      NOT: { contactName: REMOVED },
    },
    select: { id: true },
    take: 5000,
  });
  if (!tickets.length) return 0;
  const ids = tickets.map((t) => t.id);
  await db.$transaction([
    db.ticketMessage.updateMany({
      where: { ticketId: { in: ids } },
      data: { body: REMOVED, attachments: [], toAddress: null },
    }),
    db.ticket.updateMany({
      where: { id: { in: ids } },
      data: { contactName: REMOVED, contactEmail: null, contactPhone: null, chatTokenHash: null },
    }),
  ]);
  return ids.length;
}

async function abandonedLeads(cutoff: Date | null): Promise<number> {
  if (!cutoff) return 0;
  const r = await db.lead.updateMany({
    where: {
      source: "BOOKING_ABANDONED",
      convertedAt: null,
      createdAt: { lt: cutoff },
      NOT: { firstName: REMOVED },
    },
    data: {
      firstName: REMOVED,
      lastName: null,
      email: null,
      phone: null,
      companyName: null,
      addressLine1: null,
      city: null,
      message: null,
      ipAddress: null,
      referrerUrl: null,
      landingPage: null,
      photoKeys: [],
      deletedAt: new Date(),
    },
  });
  return r.count;
}

async function auditLog(cutoff: Date | null): Promise<number> {
  if (!cutoff) return 0;
  // The append-only trigger refuses deletes unless this transaction opts in.
  const [, n] = await db.$transaction([
    db.$executeRaw`SELECT set_config('brightnest.audit_purge', 'on', true)`,
    db.$executeRaw`DELETE FROM "AuditLog" WHERE "createdAt" < ${cutoff}`,
  ]);
  return n;
}

export async function runRetention(
  now = new Date(),
): Promise<{ counts: RetentionCounts; cutoffs: Cutoffs }> {
  const policy = await readSetting("retention");
  const c = retentionCutoffs(policy, now);
  const counts: RetentionCounts = {};
  counts.jobPhotos = await photos(c.jobPhotosMonths);
  counts.messageLog = c.messageLogMonths
    ? (await db.notification.deleteMany({ where: { createdAt: { lt: c.messageLogMonths } } })).count
    : 0;
  if (c.webhookPayloadDays) {
    counts.webhookEvents = (
      await db.webhookEvent.deleteMany({
        where: {
          receivedAt: { lt: c.webhookPayloadDays },
          status: { in: ["PROCESSED", "IGNORED", "FAILED"] },
        },
      })
    ).count;
    counts.webhookDeliveries = (
      await db.webhookDelivery.deleteMany({ where: { createdAt: { lt: c.webhookPayloadDays } } })
    ).count;
  }
  counts.abandonedLeads = await abandonedLeads(c.abandonedLeadMonths);
  counts.chatTranscripts = await chats(c.chatTranscriptMonths);
  counts.auditLog = await auditLog(c.auditLogYears);
  counts.sessions = (await db.session.deleteMany({ where: { expires: { lt: now } } })).count;
  counts.resetTokens = (
    await db.passwordResetToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] },
    })
  ).count;
  counts.magicLinks = (
    await db.verificationToken.deleteMany({ where: { expires: { lt: now } } })
  ).count;
  counts.syncReceipts = (
    await db.syncOp.deleteMany({
      where: { receivedAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } },
    })
  ).count;
  await logAudit({
    actor: "worker",
    action: "DELETE",
    entity: "Retention",
    after: counts,
    reason: "Scheduled data retention",
  });
  return { counts, cutoffs: c };
}
