/** Client profile reads: header + stats, overview, each tab, and the merged activity feed. */
import "server-only";

import { z } from "zod";

import { EVENT_BY_KEY } from "@/lib/notify-events";
import { db } from "@/server/db";

import { OPEN_INVOICE } from "./list";

const isId = (id: string) => z.uuid().safeParse(id).success;

export async function getClientHeader(id: string) {
  if (!isId(id)) return null;
  const c = await db.client.findFirst({
    where: { id, deletedAt: null },
    include: {
      plans: {
        where: { status: { in: ["ACTIVE", "PAUSED"] }, deletedAt: null },
        include: {
          service: { select: { name: true } },
          property: { select: { label: true, line1: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      contacts: {
        where: { deletedAt: null },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        include: {
          user: {
            select: {
              id: true,
              status: true,
              roles: { select: { role: { select: { key: true } } } },
            },
          },
          properties: { select: { id: true } },
        },
      },
    },
  });
  if (!c) return null;
  const [open, paid, rated, done] = await Promise.all([
    db.invoice.aggregate({
      where: { clientId: id, deletedAt: null, status: { in: [...OPEN_INVOICE] } },
      _sum: { totalCents: true, amountPaidCents: true, creditedCents: true },
    }),
    db.payment.aggregate({
      where: { clientId: id, status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED"] }, isTip: false },
      _sum: { amountCents: true },
    }),
    db.job.aggregate({
      where: { clientId: id, rating: { not: null } },
      _avg: { rating: true },
      _count: { rating: true },
    }),
    db.job.count({ where: { clientId: id, status: { in: ["COMPLETED", "INVOICED", "PAID"] } } }),
  ]);
  const refunds = await db.refund
    .aggregate({
      where: { payment: { clientId: id }, status: "SUCCEEDED" },
      _sum: { amountCents: true },
    })
    .catch(() => ({ _sum: { amountCents: 0 } }));
  return {
    ...c,
    stats: {
      lifetimeCents: (paid._sum.amountCents ?? 0) - (refunds._sum.amountCents ?? 0),
      avgRating: rated._avg.rating ? Math.round(rated._avg.rating * 10) / 10 : null,
      ratings: rated._count.rating,
      jobs: done,
      balanceCents: Math.max(
        0,
        (open._sum.totalCents ?? 0) -
          (open._sum.amountPaidCents ?? 0) -
          (open._sum.creditedCents ?? 0),
      ),
    },
  };
}
export type ClientHeader = NonNullable<Awaited<ReturnType<typeof getClientHeader>>>;

export async function getOverview(id: string) {
  const [properties, preferences, referrals, credits, giftCards] = await Promise.all([
    db.property.findMany({
      where: { clientId: id, deletedAt: null },
      orderBy: { createdAt: "asc" },
      include: {
        checklistTemplate: { select: { id: true, name: true, propertyId: true } },
        billingContact: { select: { id: true, firstName: true, lastName: true } },
        zone: { select: { name: true } },
        keys: { where: { deletedAt: null }, select: { tag: true, status: true } },
      },
    }),
    db.cleanerPreference.findMany({
      where: { clientId: id },
      include: {
        staff: { select: { id: true, firstName: true, lastName: true, preferredName: true } },
        property: { select: { label: true, line1: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.referral.findMany({
      where: { OR: [{ referrerClientId: id }, { referredClientId: id }] },
      include: {
        referrer: { select: { id: true, displayName: true } },
        referred: { select: { id: true, displayName: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.creditNote.findMany({ where: { clientId: id }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.giftCard.findMany({
      where: { purchaserClientId: id },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);
  return { properties, preferences, referrals, credits, giftCards };
}

export async function getJobs(id: string) {
  return db.job.findMany({
    where: { clientId: id },
    orderBy: { windowStart: "desc" },
    take: 200,
    select: {
      id: true,
      number: true,
      status: true,
      windowStart: true,
      windowEnd: true,
      totalCents: true,
      rating: true,
      frequency: true,
      service: { select: { name: true } },
      property: { select: { label: true, line1: true } },
      assignments: {
        where: { status: { not: "DECLINED" } },
        select: { staff: { select: { firstName: true, preferredName: true } } },
      },
    },
  });
}

export async function getInvoices(id: string) {
  return db.invoice.findMany({
    where: { clientId: id, deletedAt: null },
    orderBy: { issueDate: "desc" },
    take: 200,
    select: {
      id: true,
      number: true,
      status: true,
      issueDate: true,
      dueDate: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
    },
  });
}

export async function getTickets(id: string) {
  return db.ticket.findMany({
    where: { clientId: id, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      number: true,
      subject: true,
      type: true,
      status: true,
      priority: true,
      createdAt: true,
      slaDueAt: true,
    },
  });
}

export async function getNotesAndFiles(id: string) {
  const [notes, files] = await Promise.all([
    db.clientNote.findMany({
      where: { clientId: id, deletedAt: null },
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
    }),
    db.clientFile.findMany({
      where: { clientId: id, deletedAt: null },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const authorIds = [
    ...new Set(notes.map((n) => n.authorId).filter((x): x is string => Boolean(x))),
  ];
  const authors = new Map(
    (
      await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } })
    ).map((u) => [u.id, u.name]),
  );
  return {
    notes: notes.map((n) => ({
      ...n,
      author: n.authorId ? (authors.get(n.authorId) ?? null) : null,
    })),
    files,
  };
}

const MESSAGE_STATUS: Record<string, string> = {
  QUEUED: "queued",
  SENT: "sent",
  DELIVERED: "delivered",
  BOUNCED: "bounced",
  FAILED: "failed",
  SUPPRESSED: "not sent",
  READ: "read",
};

export type ActivityItem = {
  at: Date;
  kind: "job" | "payment" | "message" | "rating" | "note" | "plan" | "ticket";
  title: string;
  detail?: string;
  href?: string;
};

/** One timeline: jobs, payments, messages, ratings, notes, plan changes (audit log) and tickets. */
export async function getActivity(id: string, take = 40): Promise<ActivityItem[]> {
  const client = await db.client.findUnique({
    where: { id },
    select: {
      email: true,
      phone: true,
      contacts: { select: { userId: true, email: true, phone: true } },
      plans: { select: { id: true } },
    },
  });
  if (!client) return [];
  const userIds = client.contacts.map((c) => c.userId).filter((x): x is string => Boolean(x));
  const addresses = [
    client.email,
    client.phone,
    ...client.contacts.flatMap((c) => [c.email, c.phone]),
  ].filter((x): x is string => Boolean(x));
  const jobIds = (
    await db.job.findMany({
      where: { clientId: id },
      select: { id: true },
      orderBy: { windowStart: "desc" },
      take: 200,
    })
  ).map((j) => j.id);
  const [jobs, payments, messages, ratings, notes, plans, tickets] = await Promise.all([
    db.job.findMany({
      where: {
        clientId: id,
        OR: [
          { completedAt: { not: null } },
          { cancelledAt: { not: null } },
          { createdAt: { gte: new Date(Date.now() - 365 * 86_400_000) } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take,
      select: {
        id: true,
        number: true,
        status: true,
        createdAt: true,
        completedAt: true,
        cancelledAt: true,
        cancelReason: true,
        service: { select: { name: true } },
      },
    }),
    db.payment.findMany({
      where: { clientId: id, status: { not: "PENDING" } },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        amountCents: true,
        status: true,
        method: true,
        isTip: true,
        receivedAt: true,
        createdAt: true,
        invoice: { select: { id: true, number: true } },
      },
    }),
    db.notification.findMany({
      where: {
        channel: { in: ["EMAIL", "SMS"] },
        OR: [
          { clientId: id },
          { userId: { in: userIds } },
          { toAddress: { in: addresses } },
          { entityType: "Job", entityId: { in: jobIds } },
          { entityType: "Client", entityId: id },
        ],
      },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        channel: true,
        subject: true,
        body: true,
        status: true,
        createdAt: true,
        event: true,
        toAddress: true,
        error: true,
      },
    }),
    db.job.findMany({
      where: { clientId: id, ratedAt: { not: null } },
      orderBy: { ratedAt: "desc" },
      take,
      select: { id: true, number: true, rating: true, ratingComment: true, ratedAt: true },
    }),
    db.clientNote.findMany({
      where: { clientId: id, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take,
      select: { body: true, createdAt: true },
    }),
    db.auditLog.findMany({
      where: { entityType: "RecurringPlan", entityId: { in: client.plans.map((p) => p.id) } },
      orderBy: { createdAt: "desc" },
      take,
      select: { action: true, after: true, createdAt: true },
    }),
    db.ticket.findMany({
      where: { clientId: id, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take,
      select: { id: true, number: true, subject: true, createdAt: true },
    }),
  ]);
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  const items: ActivityItem[] = [
    ...jobs.map((j) => ({
      at: j.cancelledAt ?? j.completedAt ?? j.createdAt,
      kind: "job" as const,
      title: `J-${j.number} ${j.cancelledAt ? "cancelled" : j.completedAt ? "completed" : "booked"}`,
      detail: [j.service.name, j.cancelReason].filter(Boolean).join(" · "),
      href: `/admin/jobs/${j.id}`,
    })),
    ...payments.map((p) => ({
      at: p.receivedAt ?? p.createdAt,
      kind: "payment" as const,
      title: `${p.isTip ? "Tip" : "Payment"} ${money(p.amountCents)} ${p.status.toLowerCase().replace(/_/g, " ")}`,
      detail: [p.method.toLowerCase().replace(/_/g, " "), p.invoice?.number]
        .filter(Boolean)
        .join(" · "),
      href: p.invoice ? `/admin/invoices/${p.invoice.id}` : undefined,
    })),
    // Delivery log entries (notification engine): event, recipient and delivery status.
    ...messages.map((m) => ({
      at: m.createdAt,
      kind: "message" as const,
      title: `${m.channel === "SMS" ? "Text" : "Email"}: ${(m.event && EVENT_BY_KEY.get(m.event)?.label) ?? m.subject ?? m.body.slice(0, 60)}`,
      detail: [MESSAGE_STATUS[m.status] ?? m.status.toLowerCase(), m.toAddress, m.error]
        .filter(Boolean)
        .join(" · "),
    })),
    ...ratings.map((r) => ({
      at: r.ratedAt!,
      kind: "rating" as const,
      title: `Rated J-${r.number} ${r.rating}/5`,
      detail: r.ratingComment ?? undefined,
      href: `/admin/jobs/${r.id}`,
    })),
    ...notes.map((n) => ({
      at: n.createdAt,
      kind: "note" as const,
      title: "Note",
      detail: n.body.slice(0, 200),
    })),
    ...plans.map((p) => ({
      at: p.createdAt,
      kind: "plan" as const,
      title: `Plan ${p.action === "CREATE" ? "created" : "changed"}`,
      detail: summariseChange(p.after),
    })),
    ...tickets.map((t) => ({
      at: t.createdAt,
      kind: "ticket" as const,
      title: `Ticket T-${t.number} opened`,
      detail: t.subject,
      href: `/admin/support/${t.id}`,
    })),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, take);
}

function summariseChange(after: unknown): string | undefined {
  if (!after || typeof after !== "object") return undefined;
  const a = after as Record<string, unknown>;
  const parts = [
    a.status && `status ${String(a.status).toLowerCase()}`,
    a.frequency && `frequency ${String(a.frequency).toLowerCase().replace(/_/g, "-")}`,
    typeof a.priceCents === "number" && `price $${(a.priceCents / 100).toFixed(2)}`,
    a.pausedUntil && `paused until ${String(a.pausedUntil)}`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : undefined;
}
