/** Support inbox reads: filter chips + type/channel chips, the ticket list, one thread, the context panel. */
import "server-only";

import type { Prisma, TicketChannel, TicketType } from "@prisma/client";

import { slaState, TICKET_CHANNELS, TICKET_TYPES } from "@/lib/support";
import { balanceOf } from "@/lib/billing/invoice-math";
import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";

import { getSlaPolicy } from "./policy";

export const VIEWS = {
  open: "Open",
  mine: "Mine",
  sla: "SLA risk",
  resolved: "Resolved",
  all: "All",
} as const;
export type InboxView = keyof typeof VIEWS;
export type InboxFilters = {
  view: InboxView;
  type?: TicketType;
  channel?: TicketChannel;
  q?: string;
  ticket?: string;
};

export function parseInboxFilters(sp: Record<string, string | string[] | undefined>): InboxFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) as string | undefined;
  const view = one("view");
  const type = one("type");
  const channel = one("channel");
  const ticket = one("ticket");
  return {
    view: view && view in VIEWS ? (view as InboxView) : "open",
    type: (TICKET_TYPES as readonly string[]).includes(type ?? "")
      ? (type as TicketType)
      : undefined,
    channel: (TICKET_CHANNELS as readonly string[]).includes(channel ?? "")
      ? (channel as TicketChannel)
      : undefined,
    q: one("q")?.trim().slice(0, 80) || undefined,
    ticket: ticket && /^[0-9a-f-]{36}$/i.test(ticket) ? ticket : undefined,
  };
}

export function inboxQuery(f: InboxFilters, patch: Partial<InboxFilters> = {}) {
  const v = { ...f, ...patch };
  const q = new URLSearchParams();
  if (v.view !== "open") q.set("view", v.view);
  if (v.type) q.set("type", v.type);
  if (v.channel) q.set("channel", v.channel);
  if (v.q) q.set("q", v.q);
  if (v.ticket) q.set("ticket", v.ticket);
  return q.toString();
}

const OPEN = ["OPEN", "PENDING", "IN_PROGRESS"] as const;

function viewWhere(
  view: InboxView,
  userId: string,
  now: Date,
  riskMinutes: number,
): Prisma.TicketWhereInput {
  switch (view) {
    case "open":
      return { status: { in: [...OPEN] } };
    case "mine":
      return { status: { in: [...OPEN] }, assigneeId: userId };
    case "sla":
      return {
        status: { in: [...OPEN] },
        slaDueAt: { lte: new Date(now.getTime() + riskMinutes * 60_000) },
      };
    case "resolved":
      return { status: { in: ["RESOLVED", "CLOSED"] } };
    default:
      return {};
  }
}

function where(
  f: InboxFilters,
  userId: string,
  now: Date,
  risk: number,
  view = f.view,
): Prisma.TicketWhereInput {
  const and: Prisma.TicketWhereInput[] = [{ deletedAt: null }, viewWhere(view, userId, now, risk)];
  if (f.type) and.push({ type: f.type });
  if (f.channel) and.push({ channel: f.channel });
  if (f.q) {
    const n = Number(f.q.replace(/^t-?/i, ""));
    and.push({
      OR: [
        ...(Number.isInteger(n) && n > 0 ? [{ number: n }] : []),
        { subject: { contains: f.q, mode: "insensitive" } },
        { contactName: { contains: f.q, mode: "insensitive" } },
        { contactPhone: { contains: f.q.replace(/[^\d+]/g, "") || f.q } },
        { contactEmail: { contains: f.q, mode: "insensitive" } },
        { client: { displayName: { contains: f.q, mode: "insensitive" } } },
      ],
    });
  }
  return { AND: and };
}

export async function listInbox(f: InboxFilters, userId: string, now = new Date()) {
  const policy = await getSlaPolicy();
  const [rows, counts] = await Promise.all([
    db.ticket.findMany({
      where: where(f, userId, now, policy.atRiskMinutes),
      orderBy:
        f.view === "sla"
          ? [{ slaDueAt: "asc" }]
          : [{ lastMessageAt: { sort: "desc", nulls: "last" } }],
      take: 200,
      select: {
        id: true,
        number: true,
        subject: true,
        type: true,
        priority: true,
        status: true,
        channel: true,
        slaDueAt: true,
        resolvedAt: true,
        lastMessageAt: true,
        createdAt: true,
        contactName: true,
        contactPhone: true,
        contactEmail: true,
        client: { select: { displayName: true } },
        assignee: { select: { name: true } },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { body: true, authorType: true, isInternal: true },
        },
      },
    }),
    Promise.all(
      (Object.keys(VIEWS) as InboxView[]).map(
        async (v) =>
          [
            v,
            await db.ticket.count({
              where: where(
                { ...f, type: undefined, channel: undefined },
                userId,
                now,
                policy.atRiskMinutes,
                v,
              ),
            }),
          ] as const,
      ),
    ),
  ]);
  return {
    counts: Object.fromEntries(counts) as Record<InboxView, number>,
    rows: rows.map((t) => ({
      id: t.id,
      number: t.number,
      subject: t.subject,
      type: t.type,
      priority: t.priority,
      status: t.status,
      channel: t.channel,
      who:
        t.client?.displayName ??
        t.contactName ??
        t.contactPhone ??
        t.contactEmail ??
        "Unknown sender",
      assignee: t.assignee?.name ?? null,
      preview: t.messages[0]
        ? `${t.messages[0].authorType === "CLIENT" ? "" : t.messages[0].isInternal ? "Note: " : "You: "}${t.messages[0].body}`.slice(
            0,
            120,
          )
        : "",
      awaitingUs:
        t.messages[0]?.authorType === "CLIENT" && (OPEN as readonly string[]).includes(t.status),
      slaDueAt: t.slaDueAt?.toISOString() ?? null,
      sla: slaState(t, now, policy.atRiskMinutes),
      at: (t.lastMessageAt ?? t.createdAt).toISOString(),
    })),
    atRiskMinutes: policy.atRiskMinutes,
  };
}
export type InboxRow = Awaited<ReturnType<typeof listInbox>>["rows"][number];

type Attachment = { key: string; name: string; contentType?: string };

/** One ticket with its thread (incl. internal notes) and everything the context panel shows. */
export async function ticketThread(id: string, now = new Date()) {
  const t = await db.ticket.findFirst({
    where: { id, deletedAt: null },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
      assignee: { select: { id: true, name: true } },
      client: {
        select: {
          id: true,
          number: true,
          displayName: true,
          type: true,
          email: true,
          phone: true,
          status: true,
          autoPay: true,
          creditBalanceCents: true,
          tags: true,
          createdAt: true,
          contacts: {
            where: { deletedAt: null, isPrimary: true },
            take: 1,
            select: { firstName: true, lastName: true, phone: true, email: true, notifySms: true },
          },
        },
      },
      job: {
        select: {
          id: true,
          number: true,
          status: true,
          windowStart: true,
          completedAt: true,
          rating: true,
          ratingComment: true,
          isReclean: true,
          service: { select: { name: true } },
          property: { select: { line1: true, city: true } },
          assignments: {
            where: { publishedAt: { not: null } },
            select: { staff: { select: { firstName: true, lastName: true } } },
          },
          _count: { select: { photos: true } },
        },
      },
      recleanJob: { select: { id: true, number: true, status: true, windowStart: true } },
      incidents: {
        where: { deletedAt: null },
        select: {
          id: true,
          type: true,
          status: true,
          claimStatus: true,
          estimatedCostCents: true,
          description: true,
        },
      },
    },
  });
  if (!t) return null;
  const policy = await getSlaPolicy();
  const authorIds = [
    ...new Set(t.messages.map((m) => m.authorId).filter((x): x is string => Boolean(x))),
  ];
  const [authors, clientStats, recentJobs] = await Promise.all([
    db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } }),
    t.clientId
      ? Promise.all([
          db.invoice.findMany({
            where: {
              clientId: t.clientId,
              deletedAt: null,
              status: { in: ["SENT", "PARTIAL", "OVERDUE"] },
            },
            select: { totalCents: true, amountPaidCents: true, creditedCents: true },
          }),
          db.job.aggregate({
            where: { clientId: t.clientId, rating: { not: null } },
            _avg: { rating: true },
            _count: { rating: true },
          }),
          db.recurringPlan.findFirst({
            where: { clientId: t.clientId, status: "ACTIVE" },
            select: { frequency: true },
          }),
          db.ticket.count({ where: { clientId: t.clientId, deletedAt: null } }),
        ])
      : null,
    t.clientId
      ? db.job.findMany({
          where: {
            clientId: t.clientId,
            deletedAt: null,
            status: { in: ["COMPLETED", "INVOICED", "PAID"] },
            isReclean: false,
          },
          orderBy: { windowStart: "desc" },
          take: 6,
          select: { id: true, number: true, windowStart: true },
        })
      : [],
  ]);
  const name = new Map(authors.map((a) => [a.id, a.name]));
  const messages = await Promise.all(
    t.messages.map(async (m) => ({
      id: m.id,
      authorType: m.authorType,
      author:
        m.authorType === "CLIENT"
          ? (t.client?.contacts[0]?.firstName ?? t.contactName ?? "Client")
          : m.authorType === "SYSTEM"
            ? "System"
            : (name.get(m.authorId ?? "") ?? (m.authorType === "STAFF" ? "Cleaner" : "Office")),
      body: m.body,
      isInternal: m.isInternal,
      channel: m.channel,
      at: m.createdAt.toISOString(),
      toAddress: m.toAddress,
      attachments: await Promise.all(
        ((m.attachments as Attachment[] | null) ?? [])
          .filter((a) => a.key)
          .map(async (a) => ({
            name: a.name,
            url: await signedReadUrl(a.key, 600),
            image: (a.contentType ?? "image/").startsWith("image/"),
          })),
      ),
    })),
  );
  const optedOut =
    t.contactPhone || t.client?.contacts[0]?.phone
      ? await db.smsOptOut.findFirst({
          where: {
            phone: {
              in: [t.contactPhone, t.client?.contacts[0]?.phone].filter((x): x is string =>
                Boolean(x),
              ),
            },
          },
        })
      : null;
  return {
    ...t,
    messages,
    sla: slaState(t, now, policy.atRiskMinutes),
    smsOptedOut: Boolean(optedOut),
    recentJobs,
    clientSummary: clientStats
      ? {
          balanceCents: clientStats[0].reduce((s, i) => s + balanceOf(i), 0),
          avgRating: clientStats[1]._avg.rating,
          ratings: clientStats[1]._count.rating,
          plan: clientStats[2]?.frequency ?? null,
          tickets: clientStats[3],
        }
      : null,
  };
}
export type TicketThread = NonNullable<Awaited<ReturnType<typeof ticketThread>>>;

/** People the inbox can assign to (support.edit + admin access). */
export async function supportTeam() {
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      AND: [
        {
          roles: {
            some: { role: { permissions: { some: { permission: { key: "support.edit" } } } } },
          },
        },
        {
          roles: {
            some: { role: { permissions: { some: { permission: { key: "admin.access" } } } } },
          },
        },
      ],
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}
