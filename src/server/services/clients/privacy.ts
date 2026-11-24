/**
 * PIPEDA deletion: anonymise a client in one transaction. Personal data is scrubbed from the client,
 * contacts, logins, properties, jobs, tickets, leads, quotes' signatures, messages, consents and
 * notes/files; invoices and payments are kept for tax records (CRA: 6 years) with a bill-to snapshot.
 * Refused while visits are still booked, so no team is sent to an address we no longer hold.
 */
import "server-only";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { can } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import { DENIED, isId, type Actor, type Ctx, type Result } from "./edit";

const UPCOMING = ["REQUESTED", "CONFIRMED", "SCHEDULED", "EN_ROUTE", "IN_PROGRESS"] as const;

export const anonymiseSchema = z.object({
  confirmName: z.string().trim().min(1, "Type the client's name to confirm"),
  privacyRequestId: z.union([z.literal(""), z.uuid()]).optional(),
  reason: z.string().trim().min(3, "Say why (e.g. deletion request #12)").max(300),
});

export async function anonymiseBlockers(clientId: string) {
  const [jobs, plans] = await Promise.all([
    db.job.count({ where: { clientId, status: { in: [...UPCOMING] } } }),
    db.recurringPlan.count({
      where: { clientId, status: { in: ["ACTIVE", "PAUSED"] }, deletedAt: null },
    }),
  ]);
  return [
    jobs
      ? `${jobs} visit${jobs === 1 ? " is" : "s are"} still booked — cancel ${jobs === 1 ? "it" : "them"} first.`
      : null,
    plans
      ? `${plans} recurring plan${plans === 1 ? " is" : "s are"} still active or paused — end ${plans === 1 ? "it" : "them"} first.`
      : null,
  ].filter((x): x is string => Boolean(x));
}

export async function anonymiseClient(
  user: Actor,
  clientId: string,
  raw: z.input<typeof anonymiseSchema>,
  ctx: Ctx = {},
): Promise<Result<{ counts: Record<string, number> }>> {
  if (!can(user, "clients.edit") || !isId(clientId)) return DENIED;
  const parsed = anonymiseSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const client = await db.client.findFirst({
    where: { id: clientId, deletedAt: null },
    include: { contacts: true, properties: true },
  });
  if (!client) return { ok: false, error: "Client not found." };
  if (client.anonymisedAt) return { ok: false, error: "This client is already anonymised." };
  if (parsed.data.confirmName.toLowerCase() !== client.displayName.toLowerCase())
    return {
      ok: false,
      error: "The name you typed doesn't match.",
      fieldErrors: { confirmName: "Doesn't match the client's name" },
    };
  const blockers = await anonymiseBlockers(clientId);
  if (blockers.length) return { ok: false, error: blockers.join(" ") };

  const now = new Date();
  const emails = [client.email, ...client.contacts.map((c) => c.email)]
    .filter((x): x is string => Boolean(x))
    .map((e) => e.toLowerCase());
  const phones = [client.phone, ...client.contacts.map((c) => c.phone)].filter((x): x is string =>
    Boolean(x),
  );
  const userIds = client.contacts.map((c) => c.userId).filter((x): x is string => Boolean(x));
  const propertyIds = client.properties.map((p) => p.id);
  const billTo = {
    name: client.companyName ?? client.displayName,
    line1: client.billingLine1,
    line2: client.billingLine2,
    city: client.billingCity,
    province: client.billingProvince,
    postalCode: client.billingPostalCode,
    email: client.email,
    snapshotAt: now.toISOString(),
    reason: "PIPEDA anonymisation — retained for tax records",
  };
  const label = `Anonymised client #${client.number}`;

  const counts = await db.$transaction(
    async (tx) => {
      const c: Record<string, number> = {};
      c.invoicesSnapshotted = (
        await tx.invoice.updateMany({
          where: { clientId, billTo: { equals: Prisma.DbNull } },
          data: { billTo },
        })
      ).count;
      await tx.client.update({
        where: { id: clientId },
        data: {
          displayName: label,
          companyName: null,
          email: null,
          phone: null,
          billingLine1: null,
          billingLine2: null,
          billingCity: null,
          billingPostalCode: null,
          notes: null,
          tags: [],
          status: "CHURNED",
          autoPay: false,
          anonymisedAt: now,
        },
      });
      c.contacts = (
        await tx.contact.updateMany({
          where: { clientId },
          data: {
            firstName: "Former",
            lastName: "contact",
            title: null,
            email: null,
            phone: null,
            notificationPrefs: Prisma.DbNull,
            notifyEmail: false,
            notifySms: false,
            deletedAt: now,
          },
        })
      ).count;
      for (const id of userIds) {
        await tx.user.update({
          where: { id },
          data: {
            email: `anonymised-${randomUUID()}@invalid.brightnest`,
            name: null,
            phone: null,
            image: null,
            passwordHash: null,
            twoFactorSecretEnc: null,
            twoFactorEnabledAt: null,
            twoFactorBackupCodes: [],
            status: "DEACTIVATED",
            deletedAt: now,
          },
        });
      }
      await tx.session.deleteMany({ where: { userId: { in: userIds } } });
      await tx.account.deleteMany({ where: { userId: { in: userIds } } });
      c.properties =
        await tx.$executeRaw`UPDATE "Property" SET label = NULL, line1 = 'Address removed', line2 = NULL, "postalCode" = fsa, latitude = NULL, longitude = NULL, "petNotes" = NULL, "parkingNotes" = NULL, hazards = NULL, "accessCodeEnc" = NULL, "alarmCodeEnc" = NULL, "accessNotesEnc" = NULL, "roomPreferences" = NULL, "deletedAt" = ${now} WHERE "clientId" = ${clientId}::uuid`;
      c.jobs = (
        await tx.job.updateMany({
          where: { clientId },
          data: { instructions: null, internalNotes: null, ratingComment: null },
        })
      ).count;
      c.photos = (await tx.jobPhoto.deleteMany({ where: { job: { clientId } } })).count;
      const tickets = await tx.ticket.findMany({ where: { clientId }, select: { id: true } });
      await tx.ticket.updateMany({
        where: { clientId },
        data: { subject: "Removed (client anonymised)" },
      });
      c.ticketMessages = (
        await tx.ticketMessage.updateMany({
          where: { ticketId: { in: tickets.map((t) => t.id) } },
          data: { body: "Removed (client anonymised)", attachments: Prisma.DbNull },
        })
      ).count;
      c.leads = (
        await tx.lead.updateMany({
          where: { OR: [{ clientId }, { email: { in: emails } }] },
          data: {
            firstName: "Former",
            lastName: "lead",
            companyName: null,
            email: null,
            phone: null,
            addressLine1: null,
            city: null,
            message: null,
            ipAddress: null,
            photoKeys: [],
            referrerUrl: null,
          },
        })
      ).count;
      c.quotes = (
        await tx.quote.updateMany({
          where: { clientId },
          data: {
            signatureName: null,
            signatureIp: null,
            signatureUserAgent: null,
            signatureImageKey: null,
          },
        })
      ).count;
      c.messages = (
        await tx.notification.updateMany({
          where: {
            OR: [
              { userId: { in: userIds } },
              { toAddress: { in: [...emails, ...phones] } },
              { entityType: "Client", entityId: clientId },
            ],
          },
          data: {
            toAddress: null,
            subject: null,
            body: "Removed (client anonymised)",
            payload: Prisma.DbNull,
          },
        })
      ).count;
      c.consents = (
        await tx.consentRecord.updateMany({
          where: { OR: [{ clientId }, { email: { in: emails } }] },
          data: { email: null, phone: null, ipAddress: null, userAgent: null },
        })
      ).count;
      c.notes = (
        await tx.clientNote.updateMany({
          where: { clientId },
          data: { body: "Removed (client anonymised)", deletedAt: now },
        })
      ).count;
      c.files = (
        await tx.clientFile.updateMany({
          where: { clientId },
          data: { name: "removed", deletedAt: now },
        })
      ).count;
      c.reviews = (
        await tx.review.updateMany({
          where: { clientId },
          data: { authorName: "Former client", authorLocation: null },
        })
      ).count;
      await tx.referral.updateMany({
        where: { referrerClientId: clientId },
        data: { referredEmail: null },
      });
      await tx.cleanerPreference.deleteMany({ where: { clientId } });
      await tx.keyRecord.updateMany({
        where: { clientId, propertyId: { in: propertyIds } },
        data: { description: null },
      });
      if (parsed.data.privacyRequestId) {
        await tx.privacyRequest.updateMany({
          where: { id: parsed.data.privacyRequestId, clientId },
          data: {
            status: "COMPLETED",
            completedAt: now,
            handledById: user.id,
            resolution: "Client anonymised; invoices and payments retained for tax records.",
            email: "removed@invalid.brightnest",
          },
        });
      }
      await logAudit(
        {
          actor: { id: user.id },
          action: "UPDATE",
          entity: "Client",
          entityId: clientId,
          after: { anonymised: true, counts: c },
          reason: parsed.data.reason,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tx,
      );
      return c;
    },
    { timeout: 60_000 },
  );
  return { ok: true, counts };
}
