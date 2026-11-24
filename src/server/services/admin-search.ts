/**
 * Admin global search (⌘K): clients, jobs, invoices, staff and leads.
 * Postgres full-text search ('simple' config, prefix tsquery) ranked first, with pg_trgm
 * similarity as the fallback for typos/partial names, plus exact paths for phone digits,
 * emails, job and invoice numbers. Each group is only searched with its view permission.
 */
import "server-only";

import { Prisma } from "@prisma/client";

import { parseSearch, type ParsedSearch } from "@/lib/search-query";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";

export type SearchHit = { id: string; title: string; subtitle: string; href: string };
export type SearchGroup = {
  kind: "clients" | "jobs" | "invoices" | "staff" | "leads";
  label: string;
  hits: SearchHit[];
};

const LIMIT = 5;
/** strict_word_similarity needed for a fuzzy match: catches "prya sah" → Priya Shah, not "Maria" → "Olivia Martin". */
const FUZZY = 0.32;

type Row = { id: string; title: string; subtitle: string | null };

const tsq = (p: ParsedSearch) =>
  p.tsquery ? Prisma.sql`to_tsquery('simple', ${p.tsquery})` : Prisma.sql`NULL::tsquery`;
const digitsMatch = (column: Prisma.Sql, p: ParsedSearch) =>
  p.digits
    ? Prisma.sql`regexp_replace(coalesce(${column}, ''), '\\D', '', 'g') LIKE ${`%${p.digits}%`}`
    : Prisma.sql`FALSE`;

async function clients(p: ParsedSearch): Promise<Row[]> {
  const doc = Prisma.sql`to_tsvector('simple', coalesce(c."displayName", '') || ' ' || coalesce(c."companyName", '') || ' ' || coalesce(c.email, ''))`;
  return db.$queryRaw<Row[]>`
    SELECT c.id, c."displayName" AS title, concat_ws(' · ', c.email, c.phone, c."billingCity") AS subtitle
    FROM "Client" c
    WHERE c."deletedAt" IS NULL AND (
      (${p.tsquery} <> '' AND ${doc} @@ ${tsq(p)})
      OR strict_word_similarity(${p.text}, c."displayName") > ${FUZZY}
      OR c.email ILIKE ${`${p.email ?? p.text}%`}
      OR ${digitsMatch(Prisma.sql`c.phone`, p)}
      OR EXISTS (
        SELECT 1 FROM "Contact" k WHERE k."clientId" = c.id AND k."deletedAt" IS NULL AND (
          k.email ILIKE ${`${p.email ?? p.text}%`} OR ${digitsMatch(Prisma.sql`k.phone`, p)}
          OR (${p.tsquery} <> '' AND to_tsvector('simple', coalesce(k."firstName", '') || ' ' || coalesce(k."lastName", '')) @@ ${tsq(p)})
        )
      )
    )
    ORDER BY lower(c.email) = ${p.email ?? ""} DESC,
             c.email ILIKE ${`${p.email ?? p.text}%`} DESC,
             CASE WHEN ${digitsMatch(Prisma.sql`c.phone`, p)} THEN 0 ELSE 1 END,
             (${p.tsquery} <> '' AND ${doc} @@ ${tsq(p)}) DESC,
             strict_word_similarity(${p.text}, c."displayName") DESC, c."displayName"
    LIMIT ${LIMIT}`;
}

async function jobs(p: ParsedSearch): Promise<Row[]> {
  return db.$queryRaw<Row[]>`
    SELECT j.id, 'J-' || j.number || ' · ' || c."displayName" AS title,
           to_char(j."serviceDate", 'Mon DD, YYYY') || ' · ' || s.name || ' · ' || initcap(replace(j.status::text, '_', ' ')) || ' · ' || pr.line1 AS subtitle
    FROM "Job" j JOIN "Client" c ON c.id = j."clientId" JOIN "Service" s ON s.id = j."serviceId" JOIN "Property" pr ON pr.id = j."propertyId"
    WHERE j."deletedAt" IS NULL AND (
      j.number = ${p.jobNumber ?? -1}
      OR (${p.jobNumber === null} AND ${p.tsquery} <> '' AND to_tsvector('simple', coalesce(c."displayName", '') || ' ' || pr.line1) @@ ${tsq(p)})
    )
    ORDER BY (j.number = ${p.jobNumber ?? -1}) DESC, abs(extract(epoch FROM (j."windowStart" - now()))) ASC
    LIMIT ${LIMIT}`;
}

async function invoices(p: ParsedSearch): Promise<Row[]> {
  return db.$queryRaw<Row[]>`
    SELECT i.id, i.number || ' · ' || c."displayName" AS title,
           initcap(i.status::text) || ' · $' || to_char(i."totalCents" / 100.0, 'FM999,990.00') || ' · due ' || to_char(i."dueDate", 'Mon DD') AS subtitle
    FROM "Invoice" i JOIN "Client" c ON c.id = i."clientId"
    WHERE i."deletedAt" IS NULL AND (
      (${p.invoice}::text IS NOT NULL AND i.number ILIKE ${`%${p.invoice ?? ""}%`})
      OR (${p.invoice === null} AND ${p.tsquery} <> '' AND to_tsvector('simple', coalesce(c."displayName", '')) @@ ${tsq(p)})
    )
    ORDER BY i."issueDate" DESC
    LIMIT ${LIMIT}`;
}

async function staff(p: ParsedSearch): Promise<Row[]> {
  const doc = Prisma.sql`to_tsvector('simple', st."firstName" || ' ' || st."lastName" || ' ' || coalesce(st."preferredName", '') || ' ' || u.email)`;
  return db.$queryRaw<Row[]>`
    SELECT st.id, coalesce(st."preferredName", st."firstName") || ' ' || st."lastName" AS title,
           initcap(replace(st.status::text, '_', ' ')) || ' · ' || u.email || coalesce(' · ' || st.phone, '') AS subtitle
    FROM "Staff" st JOIN "User" u ON u.id = st."userId"
    WHERE st."deletedAt" IS NULL AND (
      (${p.tsquery} <> '' AND ${doc} @@ ${tsq(p)})
      OR strict_word_similarity(${p.text}, st."firstName" || ' ' || st."lastName") > ${FUZZY}
      OR u.email ILIKE ${`${p.email ?? p.text}%`}
      OR ${digitsMatch(Prisma.sql`st.phone`, p)}
    )
    ORDER BY u.email ILIKE ${`${p.email ?? p.text}%`} DESC, (st.status = 'ACTIVE') DESC, strict_word_similarity(${p.text}, st."firstName" || ' ' || st."lastName") DESC, st."lastName"
    LIMIT ${LIMIT}`;
}

async function leads(p: ParsedSearch): Promise<Row[]> {
  const doc = Prisma.sql`to_tsvector('simple', l."firstName" || ' ' || coalesce(l."lastName", '') || ' ' || coalesce(l."companyName", '') || ' ' || coalesce(l.email, ''))`;
  return db.$queryRaw<Row[]>`
    SELECT l.id, trim(l."firstName" || ' ' || coalesce(l."lastName", '')) || coalesce(' · ' || l."companyName", '') AS title,
           'L-' || l.number || ' · ' || initcap(replace(l.status::text, '_', ' ')) || coalesce(' · ' || l.email, '') AS subtitle
    FROM "Lead" l
    WHERE l."deletedAt" IS NULL AND (
      (${p.tsquery} <> '' AND ${doc} @@ ${tsq(p)})
      OR strict_word_similarity(${p.text}, l."firstName" || ' ' || coalesce(l."lastName", '') || ' ' || coalesce(l."companyName", '')) > ${FUZZY}
      OR l.email ILIKE ${`${p.email ?? p.text}%`}
      OR ${digitsMatch(Prisma.sql`l.phone`, p)}
    )
    ORDER BY l.email ILIKE ${`${p.email ?? p.text}%`} DESC, l."createdAt" DESC
    LIMIT ${LIMIT}`;
}

const GROUPS = [
  {
    kind: "clients",
    label: "Clients",
    permission: "clients.view",
    run: clients,
    href: (id: string) => `/admin/clients/${id}`,
  },
  {
    kind: "jobs",
    label: "Jobs",
    permission: "jobs.view",
    run: jobs,
    href: (id: string) => `/admin/jobs/${id}`,
  },
  {
    kind: "invoices",
    label: "Invoices",
    permission: "invoices.view",
    run: invoices,
    href: (id: string) => `/admin/invoices/${id}`,
  },
  {
    kind: "staff",
    label: "Staff",
    permission: "staff.view",
    run: staff,
    href: (id: string) => `/admin/staff/${id}`,
  },
  {
    kind: "leads",
    label: "Leads",
    permission: "leads.view",
    run: leads,
    href: (id: string) => `/admin/leads/${id}`,
  },
] as const;

export async function adminSearch(
  user: Pick<AuthUser, "permissions">,
  raw: string,
): Promise<SearchGroup[]> {
  const parsed = parseSearch(raw);
  if (!parsed) return [];
  const allowed = GROUPS.filter((g) => can(user, g.permission));
  const results = await Promise.all(allowed.map((g) => g.run(parsed)));
  return allowed
    .map((g, i) => ({
      kind: g.kind,
      label: g.label,
      hits: results[i]!.map((r) => ({
        id: r.id,
        title: r.title,
        subtitle: r.subtitle ?? "",
        href: g.href(r.id),
      })),
    }))
    .filter((g) => g.hits.length > 0);
}
