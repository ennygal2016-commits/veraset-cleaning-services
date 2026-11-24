/**
 * PIPEDA access request: everything we hold about a client as one JSON document (the PDF renders
 * the same data). Encrypted access codes are not decrypted into exports — they're listed as held.
 */
import "server-only";

import { db } from "@/server/db";

const held = (v: string | null) => (v ? "[held, encrypted — available on request]" : null);

export async function collectClientData(clientId: string) {
  const client = await db.client.findUnique({
    where: { id: clientId },
    include: {
      contacts: {
        include: {
          user: { select: { email: true, status: true, createdAt: true, lastLoginAt: true } },
        },
      },
      properties: true,
      plans: true,
      clientNotes: { where: { deletedAt: null } },
      files: {
        where: { deletedAt: null },
        select: { name: true, contentType: true, sizeBytes: true, createdAt: true },
      },
      preferences: { include: { staff: { select: { firstName: true } } } },
      consents: true,
      privacyRequests: true,
      referralsMade: true,
      referredVia: true,
      reviews: true,
    },
  });
  if (!client) return null;
  const emails = [client.email, ...client.contacts.map((c) => c.email)].filter((x): x is string =>
    Boolean(x),
  );
  const userIds = client.contacts.map((c) => c.userId).filter((x): x is string => Boolean(x));
  const [jobs, invoices, payments, tickets, quotes, leads, messages] = await Promise.all([
    db.job.findMany({
      where: { clientId },
      orderBy: { serviceDate: "asc" },
      select: {
        number: true,
        status: true,
        serviceDate: true,
        windowStart: true,
        totalCents: true,
        rating: true,
        ratingComment: true,
        ratingTags: true,
        tipCents: true,
        instructions: true,
        cancelReason: true,
        service: { select: { name: true } },
      },
    }),
    db.invoice.findMany({
      where: { clientId, deletedAt: null },
      orderBy: { issueDate: "asc" },
      select: {
        number: true,
        status: true,
        issueDate: true,
        dueDate: true,
        subtotalCents: true,
        taxCents: true,
        totalCents: true,
        amountPaidCents: true,
      },
    }),
    db.payment.findMany({
      where: { clientId },
      orderBy: { createdAt: "asc" },
      select: {
        amountCents: true,
        method: true,
        status: true,
        isTip: true,
        receivedAt: true,
        createdAt: true,
      },
    }),
    db.ticket.findMany({
      where: { clientId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        number: true,
        type: true,
        status: true,
        subject: true,
        createdAt: true,
        messages: { select: { authorType: true, body: true, createdAt: true, isInternal: true } },
      },
    }),
    db.quote.findMany({
      where: { clientId, deletedAt: null },
      select: {
        number: true,
        version: true,
        status: true,
        title: true,
        totalCents: true,
        signedAt: true,
        signatureName: true,
      },
    }),
    db.lead.findMany({
      where: { OR: [{ clientId }, { email: { in: emails } }] },
      select: {
        number: true,
        status: true,
        source: true,
        createdAt: true,
        message: true,
        utmSource: true,
        utmCampaign: true,
      },
    }),
    db.notification.findMany({
      where: {
        channel: { in: ["EMAIL", "SMS"] },
        OR: [
          { userId: { in: userIds } },
          { toAddress: { in: emails } },
          { entityType: "Client", entityId: clientId },
        ],
      },
      orderBy: { createdAt: "asc" },
      select: { channel: true, subject: true, status: true, createdAt: true },
    }),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    notice:
      "Personal information Brightnest holds about this client (PIPEDA access request). Internal staff-only ticket notes are excluded.",
    client: {
      number: client.number,
      name: client.displayName,
      company: client.companyName,
      type: client.type,
      status: client.status,
      email: client.email,
      phone: client.phone,
      billingAddress:
        [
          client.billingLine1,
          client.billingLine2,
          client.billingCity,
          client.billingProvince,
          client.billingPostalCode,
        ]
          .filter(Boolean)
          .join(", ") || null,
      tags: client.tags,
      creditBalanceCents: client.creditBalanceCents,
      clientSince: client.createdAt,
    },
    contacts: client.contacts
      .filter((c) => !c.deletedAt)
      .map((c) => ({
        name: [c.firstName, c.lastName].filter(Boolean).join(" "),
        title: c.title,
        email: c.email,
        phone: c.phone,
        primary: c.isPrimary,
        billing: c.isBilling,
        notifications: { email: c.notifyEmail, sms: c.notifySms, perEvent: c.notificationPrefs },
        portalLogin: c.user
          ? {
              email: c.user.email,
              status: c.user.status,
              since: c.user.createdAt,
              lastLogin: c.user.lastLoginAt,
            }
          : null,
      })),
    properties: client.properties
      .filter((p) => !p.deletedAt)
      .map((p) => ({
        label: p.label,
        address: [p.line1, p.line2, p.city, p.province, p.postalCode].filter(Boolean).join(", "),
        type: p.type,
        sqft: p.sqft,
        bedrooms: p.bedrooms,
        bathrooms: p.bathrooms,
        pets: p.hasPets ? (p.petNotes ?? "yes") : "no",
        parking: p.parkingNotes,
        hazards: p.hazards,
        entryMethod: p.entryMethod,
        accessCode: held(p.accessCodeEnc),
        alarmCode: held(p.alarmCodeEnc),
        accessNotes: held(p.accessNotesEnc),
        roomPreferences: p.roomPreferences,
      })),
    recurringPlans: client.plans.map((p) => ({
      frequency: p.frequency,
      status: p.status,
      startDate: p.startDate,
      priceCents: p.priceCents,
    })),
    visits: jobs.map((j) => ({
      job: `J-${j.number}`,
      service: j.service.name,
      date: j.serviceDate,
      status: j.status,
      totalCents: j.totalCents,
      rating: j.rating,
      ratingComment: j.ratingComment,
      ratingTags: j.ratingTags,
      tipCents: j.tipCents,
      instructions: j.instructions,
      cancelReason: j.cancelReason,
    })),
    invoices,
    payments,
    quotes,
    supportTickets: tickets.map((t) => ({
      ...t,
      number: `T-${t.number}`,
      messages: t.messages
        .filter((m) => !m.isInternal)
        .map((m) => ({ authorType: m.authorType, body: m.body, createdAt: m.createdAt })),
    })),
    cleanerPreferences: client.preferences.map((p) => ({
      kind: p.kind,
      cleaner: p.staff.firstName,
      reason: p.reason,
    })),
    officeNotes: client.clientNotes.map((n) => ({ note: n.body, at: n.createdAt })),
    files: client.files,
    leads,
    messagesSent: messages,
    consents: client.consents.map((c) => ({
      type: c.type,
      action: c.action,
      source: c.source,
      wording: c.wording,
      at: c.occurredAt,
    })),
    referrals: {
      made: client.referralsMade.map((r) => ({
        code: r.code,
        status: r.status,
        rewardCents: r.rewardCents,
      })),
      received: client.referredVia.map((r) => ({ code: r.code, status: r.status })),
    },
    reviews: client.reviews.map((r) => ({
      rating: r.rating,
      body: r.body,
      status: r.status,
      at: r.reviewedAt,
    })),
    privacyRequests: client.privacyRequests.map((r) => ({
      number: r.number,
      type: r.type,
      status: r.status,
      createdAt: r.createdAt,
      completedAt: r.completedAt,
    })),
  };
}
export type ClientDataExport = NonNullable<Awaited<ReturnType<typeof collectClientData>>>;
