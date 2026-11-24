/**
 * Service zones: FSA prefixes and/or a polygon drawn on the map, activate/deactivate, and the
 * waitlist per zone (WAITLIST leads whose postal code a zone's prefixes cover — the demand you'd
 * serve by switching an inactive zone on).
 */
import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { changedOnly } from "@/lib/settings/diff";
import { normalisePolygon, parsePrefixes, prefixCovers } from "@/lib/settings/zones";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";

type Actor = { id: string };
type Result = { ok: true; id?: string } | { ok: false; error: string };

export async function listZones() {
  const [zones, waitlist, cities] = await Promise.all([
    db.serviceZone.findMany({
      where: { deletedAt: null },
      include: {
        city: { select: { id: true, name: true } },
        _count: { select: { properties: true, staff: true } },
      },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    }),
    db.lead.findMany({
      where: { status: "WAITLIST", deletedAt: null, postalCode: { not: null } },
      select: { postalCode: true },
    }),
    db.city.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return {
    cities,
    zones: zones.map((z) => ({
      ...z,
      waitlist: waitlist.filter((l) => prefixCovers(z.fsaPrefixes, l.postalCode)).length,
    })),
    unmatchedWaitlist: waitlist.filter(
      (l) => !zones.some((z) => prefixCovers(z.fsaPrefixes, l.postalCode)),
    ).length,
  };
}

export const getZone = (id: string) =>
  db.serviceZone.findFirst({
    where: { id, deletedAt: null },
    include: { city: { select: { id: true, name: true } } },
  });

const zoneSchema = z.object({
  name: z.string().trim().min(2).max(60),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,12}$/, "Code: 2–12 letters, digits or dashes"),
  cityId: z.uuid("Pick a city"),
  prefixes: z.string().max(2000).default(""),
  polygon: z.string().max(200_000).default(""),
  capacityPerSlot: z.coerce.number().int().min(1).max(50),
  surchargeCents: z.coerce.number().int().min(0).max(100_000),
  color: z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal("")]).default(""),
});

export async function saveZone(actor: Actor, id: string | null, raw: unknown): Promise<Result> {
  const p = zoneSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid zone" };
  const { prefixes, invalid } = parsePrefixes(p.data.prefixes);
  if (invalid.length)
    return { ok: false, error: `Not postal-code prefixes: ${invalid.slice(0, 5).join(", ")}` };
  const polygon = p.data.polygon.trim() ? normalisePolygon(p.data.polygon) : null;
  if (p.data.polygon.trim() && !polygon)
    return { ok: false, error: "The drawn area isn't a valid polygon (needs at least 3 corners)." };
  if (!prefixes.length && !polygon)
    return { ok: false, error: "Add at least one postal-code prefix or draw the area on the map." };
  const clash = await db.serviceZone.findFirst({
    where: { code: p.data.code, deletedAt: null, ...(id ? { id: { not: id } } : {}) },
  });
  if (clash) return { ok: false, error: `Code ${p.data.code} is already used by ${clash.name}.` };
  const data = {
    name: p.data.name,
    code: p.data.code,
    cityId: p.data.cityId,
    fsaPrefixes: prefixes,
    capacityPerSlot: p.data.capacityPerSlot,
    surchargeCents: p.data.surchargeCents,
    color: p.data.color || null,
  };
  if (!id) {
    const zone = await db.serviceZone.create({
      data: { ...data, polygon: polygon ?? undefined, createdById: actor.id },
    });
    await logAudit({
      actor,
      action: "CREATE",
      entity: "ServiceZone",
      entityId: zone.id,
      after: { ...data, polygon: polygon ? `${polygon.coordinates[0]!.length - 1} corners` : null },
    });
    await revalidatePublic([TAGS.cities, TAGS.pricing]);
    return { ok: true, id: zone.id };
  }
  const z0 = await db.serviceZone.findFirst({ where: { id, deletedAt: null } });
  if (!z0) return { ok: false, error: "Zone not found." };
  const corners = (g: unknown) =>
    g ? `${((g as { coordinates: unknown[][] }).coordinates[0]?.length ?? 1) - 1} corners` : null;
  const diff = changedOnly(
    {
      name: z0.name,
      code: z0.code,
      cityId: z0.cityId,
      fsaPrefixes: z0.fsaPrefixes,
      capacityPerSlot: z0.capacityPerSlot,
      surchargeCents: z0.surchargeCents,
      color: z0.color,
      polygon: JSON.stringify(z0.polygon ?? null),
    },
    { ...data, polygon: JSON.stringify(polygon) },
  );
  if (!diff) return { ok: true, id };
  await db.serviceZone.update({
    where: { id },
    data: { ...data, polygon: polygon ? (polygon as Prisma.InputJsonValue) : Prisma.DbNull },
  });
  // Polygons are summarised in the audit entry (corner count), not stored twice.
  if ("polygon" in diff.after) {
    diff.before.polygon = corners(z0.polygon) as never;
    diff.after.polygon = corners(polygon) as never;
  }
  await logAudit({ actor, action: "UPDATE", entity: "ServiceZone", entityId: id, ...diff });
  await revalidatePublic([TAGS.cities, TAGS.pricing]);
  return { ok: true, id };
}

/** Inactive zones stop accepting online bookings at once (quote/zoneFor read active zones per call). */
export async function setZoneActive(actor: Actor, id: string, active: boolean): Promise<Result> {
  const z0 = await db.serviceZone.findFirst({ where: { id, deletedAt: null } });
  if (!z0) return { ok: false, error: "Zone not found." };
  if (z0.active === active) return { ok: true };
  await db.serviceZone.update({ where: { id }, data: { active } });
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "ServiceZone",
    entityId: id,
    before: { active: z0.active },
    after: { active },
  });
  await revalidatePublic([TAGS.cities, TAGS.pricing]);
  return { ok: true };
}
