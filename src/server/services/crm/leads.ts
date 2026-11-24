/** CRM reads: kanban board, filtered table (+ CSV) and the lead detail drawer. */
import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import {
  PIPELINE_STATUSES,
  SOURCE_LABEL,
  STATUS_LABEL,
  leadType,
  type Pipeline,
} from "@/lib/pipeline";
import { db } from "@/server/db";

const COMMERCIAL_TYPES = ["OFFICE", "RETAIL", "CLINIC", "COMMERCIAL"] as const;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const leadFilterSchema = z.object({
  pipeline: z.enum(["SALES", "HIRING"]).catch("SALES"),
  source: z.string().max(40).optional().catch(undefined),
  owner: z
    .union([z.literal("none"), z.uuid()])
    .optional()
    .catch(undefined),
  type: z.enum(["residential", "commercial"]).optional().catch(undefined),
  status: z.string().max(40).optional().catch(undefined),
  from: ymd.optional().catch(undefined),
  to: ymd.optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
});
export type LeadFilters = z.infer<typeof leadFilterSchema>;

export const parseLeadFilters = (sp: Record<string, string | string[] | undefined>) =>
  leadFilterSchema.parse(
    Object.fromEntries(
      Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v || undefined]),
    ),
  );

/** Toronto-day bounds are close enough as UTC−5 for a created-date filter; the table shows exact times. */
const dayStart = (d: string) => new Date(`${d}T05:00:00Z`);

export function leadWhere(f: LeadFilters, board = false): Prisma.LeadWhereInput {
  const and: Prisma.LeadWhereInput[] = [{ deletedAt: null, pipeline: f.pipeline }];
  if (board) and.push({ status: { in: [...PIPELINE_STATUSES] } });
  else if (f.status) and.push({ status: f.status as never });
  if (f.source && f.source in SOURCE_LABEL) and.push({ source: f.source as never });
  if (f.owner) and.push({ ownerId: f.owner === "none" ? null : f.owner });
  if (f.type === "commercial")
    and.push({
      OR: [{ companyName: { not: null } }, { propertyType: { in: [...COMMERCIAL_TYPES] } }],
    });
  if (f.type === "residential")
    and.push({
      companyName: null,
      OR: [{ propertyType: null }, { propertyType: { notIn: [...COMMERCIAL_TYPES] } }],
    });
  if (f.from) and.push({ createdAt: { gte: dayStart(f.from) } });
  if (f.to) and.push({ createdAt: { lt: new Date(dayStart(f.to).getTime() + 86_400_000) } });
  if (f.q) {
    const q = f.q;
    and.push({
      OR: [
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        { companyName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  return { AND: and };
}

const cardSelect = {
  id: true,
  number: true,
  status: true,
  pipeline: true,
  source: true,
  firstName: true,
  lastName: true,
  companyName: true,
  email: true,
  phone: true,
  propertyType: true,
  postalCode: true,
  message: true,
  estimatedValueCents: true,
  slaDueAt: true,
  firstRespondedAt: true,
  convertedAt: true,
  createdAt: true,
  utmSource: true,
  utmMedium: true,
  utmCampaign: true,
  frequency: true,
  owner: { select: { id: true, name: true } },
  service: { select: { name: true } },
  tasks: {
    where: { status: "OPEN" as const, deletedAt: null },
    orderBy: { dueAt: "asc" as const },
    take: 1,
    select: { title: true, dueAt: true },
  },
} satisfies Prisma.LeadSelect;

export type LeadCardRow = Prisma.LeadGetPayload<{ select: typeof cardSelect }>;

export const leadName = (l: {
  firstName: string;
  lastName: string | null;
  companyName?: string | null;
}) => (l.companyName ? `${l.companyName}` : [l.firstName, l.lastName].filter(Boolean).join(" "));

/** Plain JSON for the client board (dates as ISO strings). */
export function toCard(l: LeadCardRow) {
  return {
    id: l.id,
    number: l.number,
    status: l.status,
    name: leadName(l),
    contactName: l.companyName ? [l.firstName, l.lastName].filter(Boolean).join(" ") : null,
    valueCents: l.estimatedValueCents ?? 0,
    description:
      [l.service?.name, l.postalCode].filter(Boolean).join(" · ") || (l.message ?? "").slice(0, 80),
    type: leadType(l),
    source: SOURCE_LABEL[l.source] ?? l.source,
    slaDueAt: l.slaDueAt?.toISOString() ?? null,
    firstRespondedAt: l.firstRespondedAt?.toISOString() ?? null,
    nextTask: l.tasks[0]
      ? { title: l.tasks[0].title, dueAt: l.tasks[0].dueAt?.toISOString() ?? null }
      : null,
    owner: l.owner ? { id: l.owner.id, name: l.owner.name ?? "Unnamed" } : null,
    converted: Boolean(l.convertedAt),
    createdAt: l.createdAt.toISOString(),
  };
}
export type LeadCard = ReturnType<typeof toCard>;

/** Won/Lost columns show the last 90 days so the board stays about live work. */
const CLOSED_DAYS = 90;

export async function getBoard(f: LeadFilters) {
  const closedSince = new Date(Date.now() - CLOSED_DAYS * 86_400_000);
  const where: Prisma.LeadWhereInput = {
    AND: [
      leadWhere(f, true),
      { OR: [{ status: { notIn: ["WON", "LOST"] } }, { updatedAt: { gte: closedSince } }] },
    ],
  };
  const rows = await db.lead.findMany({
    where,
    select: cardSelect,
    orderBy: [{ createdAt: "desc" }],
    take: 400,
  });
  const cards = rows.map(toCard);
  const labels = STATUS_LABEL[f.pipeline as Pipeline];
  return PIPELINE_STATUSES.map((status) => {
    const inCol = cards.filter((c) => c.status === status);
    return {
      status,
      label: labels[status],
      count: inCol.length,
      valueCents: inCol.reduce((s, c) => s + c.valueCents, 0),
      cards: inCol,
    };
  });
}
export type BoardColumn = Awaited<ReturnType<typeof getBoard>>[number];

export async function getTable(f: LeadFilters, take = 500) {
  const rows = await db.lead.findMany({
    where: leadWhere(f),
    select: cardSelect,
    orderBy: { createdAt: "desc" },
    take,
  });
  return rows;
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  // Neutralise spreadsheet formulas (CSV injection) and quote every cell.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function leadsCsv(rows: LeadCardRow[]): string {
  const head = [
    "Lead #",
    "Name",
    "Company",
    "Email",
    "Phone",
    "Status",
    "Source",
    "Type",
    "Service",
    "Postal code",
    "Value",
    "Owner",
    "Created",
    "First response",
    "UTM source",
    "UTM medium",
    "UTM campaign",
  ];
  const body = rows.map((l) =>
    [
      l.number,
      [l.firstName, l.lastName].filter(Boolean).join(" "),
      l.companyName,
      l.email,
      l.phone,
      l.status,
      SOURCE_LABEL[l.source] ?? l.source,
      leadType(l),
      l.service?.name,
      l.postalCode,
      l.estimatedValueCents != null ? (l.estimatedValueCents / 100).toFixed(2) : "",
      l.owner?.name,
      l.createdAt,
      l.firstRespondedAt,
      l.utmSource,
      l.utmMedium,
      l.utmCampaign,
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.map(csvCell).join(","), ...body].join("\r\n") + "\r\n";
}

export async function getLeadDetail(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  return db.lead.findFirst({
    where: { id, deletedAt: null },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      service: { select: { id: true, name: true, slug: true } },
      client: { select: { id: true, displayName: true, status: true } },
      activities: {
        orderBy: { occurredAt: "desc" },
        take: 100,
        include: { actor: { select: { name: true } } },
      },
      tasks: {
        where: { deletedAt: null, status: { not: "CANCELLED" } },
        orderBy: [{ status: "asc" }, { dueAt: "asc" }],
        include: { assignee: { select: { id: true, name: true } } },
      },
      quotes: {
        where: { deletedAt: null },
        orderBy: [{ number: "desc" }, { version: "desc" }],
        select: {
          id: true,
          number: true,
          version: true,
          status: true,
          title: true,
          totalCents: true,
          sentAt: true,
          expiresAt: true,
        },
      },
      walkthroughs: {
        where: { deletedAt: null },
        orderBy: { startsAt: "desc" },
        include: { assignee: { select: { name: true } } },
      },
    },
  });
}
export type LeadDetail = NonNullable<Awaited<ReturnType<typeof getLeadDetail>>>;

/** Office users who can own leads (leads.edit + admin access). */
export async function leadOwners() {
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      roles: { some: { role: { permissions: { some: { permission: { key: "leads.edit" } } } } } },
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
}

/** People who can run a walkthrough: office staff and team leads. */
export async function walkthroughAssignees() {
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      roles: { some: { role: { key: { in: ["OWNER", "OFFICE_MANAGER", "TEAM_LEAD"] } } } },
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}
