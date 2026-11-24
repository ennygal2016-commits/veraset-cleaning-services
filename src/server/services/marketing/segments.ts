/**
 * Audience resolution for campaigns: segment rules → contacts. Every audience is intersected with
 * Contact.marketingEmail (express consent, cleared by any unsubscribe), so no rule can reach someone
 * who opted out. Blacklisted, anonymised and deleted clients are never included.
 */
import "server-only";

import type { Prisma } from "@prisma/client";

import { checkRules, describeRules, parseRules, type SegmentRules } from "@/lib/marketing/segments";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

const DONE = ["COMPLETED", "INVOICED", "PAID"] as const;
const UPCOMING = ["REQUESTED", "CONFIRMED", "SCHEDULED", "EN_ROUTE", "IN_PROGRESS"] as const;
const day = (now: Date, days: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days));

export function clientWhereFor(r: SegmentRules, now = new Date()): Prisma.ClientWhereInput {
  const and: Prisma.ClientWhereInput[] = [
    { deletedAt: null, anonymisedAt: null, status: { notIn: ["BLACKLISTED"] } },
  ];
  if (r.clientTypes.length) and.push({ type: { in: r.clientTypes } });
  if (r.cityIds.length)
    and.push({ properties: { some: { cityId: { in: r.cityIds }, deletedAt: null } } });
  if (r.tags.length) and.push({ tags: { hasSome: r.tags } });
  if (r.plan === "active")
    and.push({
      plans: {
        some: {
          status: "ACTIVE",
          deletedAt: null,
          ...(r.frequencies.length ? { frequency: { in: r.frequencies } } : {}),
        },
      },
    });
  if (r.plan === "none") and.push({ plans: { none: { status: "ACTIVE", deletedAt: null } } });
  if (r.oneTimeOnly)
    and.push(
      { plans: { none: { deletedAt: null } } },
      { jobs: { some: { status: { in: [...DONE] }, deletedAt: null } } },
    );
  if (r.notSeenDays) {
    const cutoff = day(now, r.notSeenDays);
    and.push(
      { jobs: { some: { status: { in: [...DONE] }, deletedAt: null } } },
      {
        jobs: {
          none: { status: { in: [...DONE] }, deletedAt: null, serviceDate: { gte: cutoff } },
        },
      },
      {
        jobs: {
          none: {
            status: { in: [...UPCOMING] },
            deletedAt: null,
            serviceDate: { gte: day(now, 0) },
          },
        },
      }, // already coming back
    );
  }
  if (r.seenWithinDays)
    and.push({
      jobs: {
        some: {
          status: { in: [...DONE] },
          deletedAt: null,
          serviceDate: { gte: day(now, r.seenWithinDays) },
        },
      },
    });
  return { AND: and };
}

export function contactWhereFor(r: SegmentRules, now = new Date()): Prisma.ContactWhereInput {
  return {
    deletedAt: null,
    email: { not: null },
    marketingEmail: true,
    client: clientWhereFor(r, now),
  };
}

export type AudienceMember = {
  contactId: string;
  clientId: string;
  email: string;
  firstName: string;
  lastName: string | null;
};

/** Consented contacts matching the rules, one per email address (primary contact wins). */
export async function resolveAudience(raw: unknown, now = new Date()): Promise<AudienceMember[]> {
  const rules = parseRules(raw);
  const rows = await db.contact.findMany({
    where: contactWhereFor(rules, now),
    select: {
      id: true,
      clientId: true,
      email: true,
      firstName: true,
      lastName: true,
      isPrimary: true,
    },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const seen = new Set<string>();
  const out: AudienceMember[] = [];
  for (const c of rows) {
    const email = c.email!.trim().toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({
      contactId: c.id,
      clientId: c.clientId,
      email,
      firstName: c.firstName,
      lastName: c.lastName,
    });
  }
  return out;
}

/** Size + a few sample names for the builder; also how many matched but have no consent. */
export async function previewAudience(raw: unknown, now = new Date()) {
  const rules = parseRules(raw);
  const error = checkRules(rules);
  if (error) return { ok: false as const, error };
  const [members, everyone, cities] = await Promise.all([
    resolveAudience(rules, now),
    db.contact.count({
      where: { deletedAt: null, email: { not: null }, client: clientWhereFor(rules, now) },
    }),
    rules.cityIds.length
      ? db.city.findMany({ where: { id: { in: rules.cityIds } }, select: { id: true, name: true } })
      : [],
  ]);
  return {
    ok: true as const,
    count: members.length,
    withoutConsent: Math.max(0, everyone - members.length),
    sample: members.slice(0, 5).map((m) => `${m.firstName} ${m.lastName ?? ""}`.trim()),
    description: describeRules(rules, Object.fromEntries(cities.map((c) => [c.id, c.name]))),
  };
}

export async function saveSegment(
  actor: { id: string },
  input: { id?: string; name: string; rules: unknown },
) {
  const rules = parseRules(input.rules);
  const name = input.name.trim().slice(0, 80);
  if (name.length < 2) return { ok: false as const, error: "Name the segment." };
  const err = checkRules(rules);
  if (err) return { ok: false as const, error: err };
  const seg = input.id
    ? await db.segment.update({ where: { id: input.id }, data: { name, rules } })
    : await db.segment.create({ data: { name, rules, createdById: actor.id } });
  await logAudit({
    actor,
    action: input.id ? "UPDATE" : "CREATE",
    entity: "Segment",
    entityId: seg.id,
    after: { name, rules },
  });
  return { ok: true as const, id: seg.id };
}

export async function deleteSegment(actor: { id: string }, id: string) {
  await db.segment.update({ where: { id }, data: { deletedAt: new Date() } });
  await logAudit({ actor, action: "DELETE", entity: "Segment", entityId: id });
  return { ok: true as const };
}

export const listSegments = () =>
  db.segment.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" } });
