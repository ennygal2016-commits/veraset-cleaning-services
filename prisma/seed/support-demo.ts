/**
 * Phase 15 inbox demo: canned replies, a website-chat conversation, channel + activity fields on the
 * seeded tickets (so the inbox sorts and threads like live data), and the SMS ticket tied to the
 * client's mobile number so replies to the business number land in the same conversation.
 */
import type { PrismaClient } from "@prisma/client";

const CANNED: [string, string, string][] = [
  [
    "support.reply.sorry-reclean",
    "Sorry, we'll come back",
    "Hi {{firstName}}, I'm sorry the clean wasn't up to our standard. We'd like to send the team back at no charge — does tomorrow morning work?",
  ],
  [
    "support.reply.reclean-booked",
    "Re-clean booked",
    "Hi {{firstName}}, your re-clean is booked. The team will text you when they're on the way. Thanks for letting us know.",
  ],
  [
    "support.reply.pay-link",
    "How to pay",
    "Hi {{firstName}}, you can pay securely with the link in your invoice email, by Interac e-Transfer, or in your account under Invoices.",
  ],
  [
    "support.reply.preauth",
    "Card pre-authorisation",
    "Hi {{firstName}}, the second charge is a temporary pre-authorisation. It drops off on its own within 3–5 business days.",
  ],
];

export async function seedSupportDemo(db: PrismaClient, ctx: { officeUserId: string }) {
  await db.messageTemplate.createMany({
    data: CANNED.map(([key, name, body]) => ({
      key,
      channel: "EMAIL" as const,
      name,
      body,
      createdById: ctx.officeUserId,
    })),
  });

  // Message channels follow the ticket's channel for client messages and email/portal replies.
  await db.$executeRaw`UPDATE "TicketMessage" m SET "channel" = t."channel" FROM "Ticket" t WHERE t."id" = m."ticketId" AND m."authorType" IN ('CLIENT', 'OFFICE') AND NOT m."isInternal" AND t."channel" IN ('PORTAL', 'EMAIL', 'SMS', 'CHAT', 'PHONE')`;

  // The SMS conversation is keyed by the client's mobile number.
  const smsTicket = await db.ticket.findFirst({
    where: { channel: "SMS" },
    select: {
      id: true,
      client: {
        select: {
          phone: true,
          contacts: {
            where: { isPrimary: true },
            take: 1,
            select: { phone: true, firstName: true },
          },
        },
      },
    },
  });
  const phone = smsTicket?.client?.contacts[0]?.phone ?? smsTicket?.client?.phone;
  if (smsTicket && phone) {
    const d = phone.replace(/\D/g, "").slice(-10);
    await db.ticket.update({
      where: { id: smsTicket.id },
      data: {
        contactPhone: d.length === 10 ? `+1${d}` : null,
        contactName: smsTicket.client?.contacts[0]?.firstName ?? null,
      },
    });
  }

  // Website chat from a visitor who isn't a client yet.
  const now = Date.now();
  await db.ticket.create({
    data: {
      type: "GENERAL",
      priority: "NORMAL",
      status: "OPEN",
      channel: "CHAT",
      subject: "Chat: Do you do post-renovation cleans in the South End?",
      contactName: "Jamie",
      contactEmail: "jamie.visitor@example.com",
      slaDueAt: new Date(now + 3 * 3_600_000),
      lastMessageAt: new Date(now - 20 * 60_000),
      createdAt: new Date(now - 25 * 60_000),
      messages: {
        create: [
          {
            authorType: "CLIENT",
            channel: "CHAT",
            body: "Hi! Do you do post-renovation cleans in the South End? We just finished a kitchen reno.",
            createdAt: new Date(now - 25 * 60_000),
          },
          {
            authorType: "CLIENT",
            channel: "CHAT",
            body: "It's a semi, about 1,600 sq ft.",
            createdAt: new Date(now - 20 * 60_000),
          },
        ],
      },
    },
  });

  await db.$executeRaw`UPDATE "Ticket" t SET "lastMessageAt" = COALESCE((SELECT MAX(m."createdAt") FROM "TicketMessage" m WHERE m."ticketId" = t."id"), t."createdAt") WHERE t."lastMessageAt" IS NULL`;
  // One damage claim filed with the insurer, for the incident screens.
  await db.incident.updateMany({
    where: { type: "DAMAGE", status: "INVESTIGATING" },
    data: {
      claimStatus: "FILED",
      status: "CLAIM_FILED",
      insurer: "Intact Insurance",
      insuranceClaimNumber: "CLM-2026-118",
    },
  });
}
