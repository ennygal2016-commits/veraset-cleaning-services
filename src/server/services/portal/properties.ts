/**
 * Portal properties: addresses, encrypted access details (write-only here — stored codes are never
 * shown back; the client replaces or clears them), pets, room preferences, preferred/blocked cleaners.
 */
import "server-only";

import { z } from "zod";

import { ENTRY_METHODS, HOME_TYPES, SIZE_BANDS } from "@/lib/booking";
import { findZone, normalizePostal } from "@/lib/postal";
import { encryptOptional } from "@/server/crypto";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import { isUuid } from "./bookings";
import { jobWhere, propertyWhere, type PortalScope } from "./scope-where";

export const ROOMS = ["Kitchen", "Bathrooms", "Bedrooms", "Living areas", "Other"] as const;
const keys = <T extends string>(l: readonly (readonly [T, ...string[]])[]) =>
  l.map(([k]) => k) as [T, ...T[]];
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);
/** Secrets: "" keeps the stored value, "__clear__" removes it, anything else replaces it. */
const secret = (max: number) => z.string().trim().max(max).optional().default("");

export const propertySchema = z.object({
  label: opt(40),
  line1: z.string().trim().min(3, "Enter the street address").max(120),
  line2: opt(60),
  city: z.string().trim().min(2, "Enter the city").max(60),
  postalCode: z
    .string()
    .trim()
    .transform(
      (v, c) =>
        normalizePostal(v) ??
        (c.addIssue({ code: "custom", message: "Enter a valid postal code" }), ""),
    ),
  type: z.enum([
    ...keys(HOME_TYPES),
    "APARTMENT",
    "OFFICE",
    "RETAIL",
    "CLINIC",
    "COMMERCIAL",
    "OTHER",
  ]),
  sizeBand: z.enum(keys(SIZE_BANDS)).optional().nullable(),
  bedrooms: z.coerce.number().int().min(0).max(20),
  bathrooms: z.coerce.number().int().min(0).max(20),
  hasPets: z.boolean(),
  petNotes: opt(300),
  parkingNotes: opt(300),
  entryMethod: z.enum(keys(ENTRY_METHODS)),
  accessCode: secret(60),
  alarmCode: secret(30),
  accessNotes: secret(500),
  // Any short room key: the form edits ROOMS, but keys entered by the office (e.g. "kitchen") are kept.
  roomPreferences: z
    .record(z.string().trim().min(1).max(40), z.string().trim().max(300))
    .refine((r) => Object.keys(r).length <= 20, "Too many rooms")
    .optional()
    .default({}),
});
export type PropertyInput = z.input<typeof propertySchema>;

type Ctx = { ip?: string | null; userAgent?: string | null };
const CLEAR = "__clear__";

export async function listProperties(scope: PortalScope) {
  return db.property.findMany({
    where: propertyWhere(scope),
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      label: true,
      line1: true,
      line2: true,
      city: true,
      postalCode: true,
      type: true,
      hasPets: true,
      zoneId: true,
    },
  });
}

export async function getProperty(scope: PortalScope, id: string) {
  if (!isUuid(id)) return null;
  const p = await db.property.findFirst({ where: propertyWhere(scope, { id }) });
  if (!p) return null;
  const { accessCodeEnc, alarmCodeEnc, accessNotesEnc, ...rest } = p;
  return {
    ...rest,
    hasAccessCode: Boolean(accessCodeEnc),
    hasAlarmCode: Boolean(alarmCodeEnc),
    hasAccessNotes: Boolean(accessNotesEnc),
  };
}

function secretUpdate(v: string, context: string): string | null | undefined {
  if (!v) return undefined; // keep
  if (v === CLEAR) return null;
  return encryptOptional(v, context);
}

export async function saveProperty(
  scope: PortalScope,
  id: string | null,
  raw: PropertyInput,
  ctx: Ctx = {},
) {
  const parsed = propertySchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false as const,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  if (scope.restricted && !id)
    return { ok: false as const, error: "Ask your account owner to add locations." };
  const d = parsed.data;
  const zones = await db.serviceZone.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, cityId: true, fsaPrefixes: true, active: true },
  });
  const zone = findZone(d.postalCode, zones);
  const data = {
    label: d.label,
    line1: d.line1,
    line2: d.line2,
    city: d.city,
    postalCode: d.postalCode,
    fsa: d.postalCode.slice(0, 3),
    zoneId: zone?.id ?? null,
    cityId: zone?.cityId ?? null,
    type: d.type,
    sizeBand: d.sizeBand ?? null,
    bedrooms: d.bedrooms,
    bathrooms: d.bathrooms,
    hasPets: d.hasPets,
    petNotes: d.hasPets ? d.petNotes : null,
    parkingNotes: d.parkingNotes,
    entryMethod: d.entryMethod,
    roomPreferences: Object.fromEntries(Object.entries(d.roomPreferences).filter(([, v]) => v)),
    accessCodeEnc: secretUpdate(d.accessCode, "Property.accessCode"),
    alarmCodeEnc: secretUpdate(d.alarmCode, "Property.alarmCode"),
    accessNotesEnc: secretUpdate(d.accessNotes, "Property.accessNotes"),
  };
  const created = !id;
  if (id) {
    const { count } = await db.property.updateMany({ where: propertyWhere(scope, { id }), data });
    if (!count) return { ok: false as const, error: "Property not found." };
  } else {
    const created = await db.property.create({
      data: {
        ...data,
        clientId: scope.clientId,
        accessCodeEnc: data.accessCodeEnc ?? null,
        alarmCodeEnc: data.alarmCodeEnc ?? null,
        accessNotesEnc: data.accessNotesEnc ?? null,
      },
    });
    id = created.id;
  }
  // Audit what changed, never the codes themselves.
  await logAudit({
    actor: { id: scope.userId },
    action: created ? "CREATE" : "UPDATE",
    entity: "Property",
    entityId: id,
    after: {
      line1: d.line1,
      postalCode: d.postalCode,
      entryMethod: d.entryMethod,
      accessCode: d.accessCode ? (d.accessCode === CLEAR ? "cleared" : "replaced") : "unchanged",
      alarmCode: d.alarmCode ? (d.alarmCode === CLEAR ? "cleared" : "replaced") : "unchanged",
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const, id, outsideArea: !zone };
}

/** Cleaners who've worked for this client (12 months) + current preferences. */
export async function cleanerPreferences(scope: PortalScope, propertyId: string) {
  const [past, prefs] = await Promise.all([
    db.assignment.findMany({
      where: {
        job: jobWhere(scope, {
          windowStart: { gte: new Date(Date.now() - 365 * 86_400_000) },
          status: { in: ["COMPLETED", "INVOICED", "PAID"] },
        }),
      },
      distinct: ["staffId"],
      select: {
        staff: { select: { id: true, firstName: true, preferredName: true, lastName: true } },
      },
    }),
    db.cleanerPreference.findMany({
      where: { clientId: scope.clientId, OR: [{ propertyId }, { propertyId: null }] },
      select: {
        staffId: true,
        kind: true,
        propertyId: true,
        staff: { select: { id: true, firstName: true, preferredName: true, lastName: true } },
      },
    }),
  ]);
  const people = new Map<
    string,
    { id: string; name: string; kind: "PREFERRED" | "BLOCKED" | null }
  >();
  const name = (s: { firstName: string; preferredName: string | null; lastName: string }) =>
    `${s.preferredName ?? s.firstName} ${s.lastName[0] ?? ""}.`;
  for (const a of past) people.set(a.staff.id, { id: a.staff.id, name: name(a.staff), kind: null });
  for (const p of prefs)
    people.set(p.staffId, {
      id: p.staffId,
      name: name(p.staff),
      kind: p.kind as "PREFERRED" | "BLOCKED",
    });
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function setCleanerPreference(
  scope: PortalScope,
  propertyId: string,
  staffId: string,
  kind: "PREFERRED" | "BLOCKED" | null,
  ctx: Ctx = {},
) {
  if (!isUuid(propertyId) || !isUuid(staffId)) return { ok: false as const, error: "Not found." };
  const property = await db.property.findFirst({
    where: propertyWhere(scope, { id: propertyId }),
    select: { id: true },
  });
  if (!property) return { ok: false as const, error: "Property not found." };
  const allowed = (await cleanerPreferences(scope, propertyId)).some((p) => p.id === staffId);
  if (!allowed)
    return { ok: false as const, error: "You can only choose cleaners who've worked for you." };
  const where = { clientId_propertyId_staffId: { clientId: scope.clientId, propertyId, staffId } };
  // Account-wide rows (propertyId null) are superseded by the per-property choice.
  await db.cleanerPreference.deleteMany({
    where: { clientId: scope.clientId, staffId, propertyId: null },
  });
  if (kind)
    await db.cleanerPreference.upsert({
      where,
      create: { clientId: scope.clientId, propertyId, staffId, kind, createdById: scope.userId },
      update: { kind },
    });
  else
    await db.cleanerPreference.deleteMany({
      where: { clientId: scope.clientId, propertyId, staffId },
    });
  await logAudit({
    actor: { id: scope.userId },
    action: "UPDATE",
    entity: "CleanerPreference",
    entityId: staffId,
    after: { propertyId, kind },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}
