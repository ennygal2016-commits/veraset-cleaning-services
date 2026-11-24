/** Clients list: server-side filters (type, status, city, plan, tag, balance > 0), CSV export. */
import "server-only";

import type { ClientStatus, ClientType, Prisma } from "@prisma/client";
import { z } from "zod";

import { toCsv } from "@/lib/csv";
import { db } from "@/server/db";

export const OPEN_INVOICE = ["SENT", "PARTIAL", "OVERDUE"] as const;
const PLAN_VALUES = ["active", "none", "WEEKLY", "BIWEEKLY", "EVERY_4_WEEKS", "MONTHLY"] as const;

export const clientFilterSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  type: z
    .enum(["RESIDENTIAL", "COMMERCIAL", "PROPERTY_MANAGER", "AIRBNB_HOST"])
    .optional()
    .catch(undefined),
  status: z
    .enum(["LEAD", "ACTIVE", "PAUSED", "CHURNED", "BLACKLISTED"])
    .optional()
    .catch(undefined),
  city: z.string().trim().max(80).optional().catch(undefined),
  plan: z.enum(PLAN_VALUES).optional().catch(undefined),
  tag: z.string().trim().max(40).optional().catch(undefined),
  balance: z.literal("1").optional().catch(undefined),
});
export type ClientFilters = z.infer<typeof clientFilterSchema>;
export const FILTER_KEYS = Object.keys(clientFilterSchema.shape) as (keyof ClientFilters)[];

export const parseClientFilters = (sp: Record<string, string | string[] | undefined>) =>
  clientFilterSchema.parse(
    Object.fromEntries(
      Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v || undefined]),
    ),
  );

export function filterQuery(f: ClientFilters): string {
  const q = new URLSearchParams();
  for (const k of FILTER_KEYS) if (f[k]) q.set(k, String(f[k]));
  return q.toString();
}

/** Outstanding balance per client: open invoices' total − paid. */
export async function balances(clientIds?: string[]) {
  const rows = await db.invoice.groupBy({
    by: ["clientId"],
    where: {
      deletedAt: null,
      status: { in: [...OPEN_INVOICE] },
      ...(clientIds ? { clientId: { in: clientIds } } : {}),
    },
    _sum: { totalCents: true, amountPaidCents: true, creditedCents: true },
  });
  return new Map(
    rows.map((r) => [
      r.clientId,
      (r._sum.totalCents ?? 0) - (r._sum.amountPaidCents ?? 0) - (r._sum.creditedCents ?? 0),
    ]),
  );
}

export async function clientWhere(f: ClientFilters): Promise<Prisma.ClientWhereInput> {
  const and: Prisma.ClientWhereInput[] = [{ deletedAt: null }];
  if (f.type) and.push({ type: f.type as ClientType });
  if (f.status) and.push({ status: f.status as ClientStatus });
  if (f.city)
    and.push({
      properties: { some: { deletedAt: null, city: { equals: f.city, mode: "insensitive" } } },
    });
  if (f.tag) and.push({ tags: { has: f.tag } });
  if (f.plan === "active") and.push({ plans: { some: { status: "ACTIVE", deletedAt: null } } });
  else if (f.plan === "none") and.push({ plans: { none: { status: "ACTIVE", deletedAt: null } } });
  else if (f.plan)
    and.push({ plans: { some: { status: "ACTIVE", deletedAt: null, frequency: f.plan } } });
  if (f.balance) {
    const owing = [...(await balances()).entries()]
      .filter(([, cents]) => cents > 0)
      .map(([id]) => id);
    and.push({ id: { in: owing } });
  }
  if (f.q) {
    const q = f.q;
    const digits = q.replace(/\D/g, "");
    and.push({
      OR: [
        { displayName: { contains: q, mode: "insensitive" } },
        { companyName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
        ...(/^\d+$/.test(q) ? [{ number: Number(q) }] : []),
      ],
    });
  }
  return { AND: and };
}

export const LIST_LIMIT = 2000;

export async function listClients(f: ClientFilters, take = LIST_LIMIT) {
  const where = await clientWhere(f);
  const [rows, total] = await Promise.all([
    db.client.findMany({
      where,
      orderBy: { displayName: "asc" },
      take,
      select: {
        id: true,
        number: true,
        displayName: true,
        companyName: true,
        type: true,
        status: true,
        email: true,
        phone: true,
        tags: true,
        createdAt: true,
        properties: {
          where: { deletedAt: null },
          select: { city: true },
          take: 1,
          orderBy: { createdAt: "asc" },
        },
        plans: {
          where: { status: "ACTIVE", deletedAt: null },
          select: { frequency: true },
          take: 1,
        },
        _count: {
          select: { jobs: { where: { status: { in: ["COMPLETED", "INVOICED", "PAID"] } } } },
        },
      },
    }),
    db.client.count({ where }),
  ]);
  const bal = await balances(rows.map((r) => r.id));
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      number: r.number,
      name: r.displayName,
      company: r.companyName,
      type: r.type,
      status: r.status,
      email: r.email,
      phone: r.phone,
      tags: r.tags,
      city: r.properties[0]?.city ?? null,
      plan: r.plans[0]?.frequency ?? null,
      jobs: r._count.jobs,
      balanceCents: Math.max(0, bal.get(r.id) ?? 0),
      since: r.createdAt.toISOString(),
    })),
  };
}
export type ClientRow = Awaited<ReturnType<typeof listClients>>["rows"][number];

export async function filterOptions() {
  const [cities, tags] = await Promise.all([
    db.property.findMany({
      where: { deletedAt: null, client: { deletedAt: null } },
      distinct: ["city"],
      select: { city: true },
      orderBy: { city: "asc" },
    }),
    db.$queryRaw<
      { tag: string }[]
    >`SELECT DISTINCT unnest(tags) AS tag FROM "Client" WHERE "deletedAt" IS NULL ORDER BY 1`,
  ]);
  return { cities: cities.map((c) => c.city), tags: tags.map((t) => t.tag) };
}

export function clientsCsv(rows: ClientRow[]) {
  return toCsv([
    [
      "Client #",
      "Name",
      "Company",
      "Type",
      "Status",
      "Email",
      "Phone",
      "City",
      "Plan",
      "Completed jobs",
      "Balance",
      "Tags",
      "Client since",
    ],
    ...rows.map((r) => [
      r.number,
      r.name,
      r.company,
      r.type,
      r.status,
      r.email,
      r.phone,
      r.city,
      r.plan,
      r.jobs,
      (r.balanceCents / 100).toFixed(2),
      r.tags.join("|"),
      r.since.slice(0, 10),
    ]),
  ]);
}
