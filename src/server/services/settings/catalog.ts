/**
 * Service catalogue settings: operational fields of services (marketing copy stays in
 * Marketing → Services) and add-ons. Every change is audited with the changed fields only and
 * the public booking/pricing caches are revalidated, so the next quote uses it.
 */
import "server-only";

import { z } from "zod";

import { changedOnly } from "@/lib/settings/diff";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";

type Actor = { id: string };
type Result = { ok: true; id?: string } | { ok: false; error: string };
const CACHE = [TAGS.services, TAGS.pricing] as const;

export async function listCatalog() {
  const [services, addOns, checklists] = await Promise.all([
    db.service.findMany({
      where: { deletedAt: null },
      orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
      include: { addOns: { select: { id: true } } },
    }),
    db.addOn.findMany({
      where: { deletedAt: null },
      orderBy: { sortOrder: "asc" },
      include: { services: { select: { id: true } } },
    }),
    db.checklistTemplate.findMany({
      where: { deletedAt: null, propertyId: null, active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return { services, addOns, checklists };
}

const serviceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  active: z.boolean(),
  bookableOnline: z.boolean(),
  taxable: z.boolean(),
  defaultTeamSize: z.coerce.number().int().min(1).max(8),
  requiredSkill: z
    .string()
    .trim()
    .max(60)
    .transform((v) => v || null),
  checklistTemplateId: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  sortOrder: z.coerce.number().int().min(0).max(999),
  addOnIds: z.array(z.uuid()).max(50),
});

export async function updateService(actor: Actor, id: string, raw: unknown): Promise<Result> {
  const p = serviceSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid service" };
  const s = await db.service.findFirst({
    where: { id, deletedAt: null },
    include: { addOns: { select: { id: true } } },
  });
  if (!s) return { ok: false, error: "Service not found." };
  const { addOnIds, ...fields } = p.data;
  const before = {
    name: s.name,
    active: s.active,
    bookableOnline: s.bookableOnline,
    taxable: s.taxable,
    defaultTeamSize: s.defaultTeamSize,
    requiredSkill: s.requiredSkill,
    checklistTemplateId: s.checklistTemplateId,
    sortOrder: s.sortOrder,
    addOnIds: s.addOns.map((a) => a.id).sort(),
  };
  const after = { ...fields, addOnIds: [...addOnIds].sort() };
  const diff = changedOnly(before, after);
  if (!diff) return { ok: true };
  await db.service.update({
    where: { id },
    data: { ...fields, addOns: { set: addOnIds.map((a) => ({ id: a })) } },
  });
  await logAudit({ actor, action: "UPDATE", entity: "Service", entityId: id, ...diff });
  await revalidatePublic([...CACHE], ["/cleaning-services"]);
  return { ok: true };
}

const addOnSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z
    .string()
    .trim()
    .max(240)
    .transform((v) => v || null),
  priceCents: z.coerce.number().int().min(0).max(1_000_000),
  extraMinutes: z.coerce.number().int().min(0).max(600),
  taxable: z.boolean(),
  active: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(999),
  serviceIds: z.array(z.uuid()).max(50),
});

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "add-on";

/**
 * Add-on prices apply to new quotes only: existing jobs keep their JobAddOn price snapshot.
 * `id` null creates one.
 */
export async function saveAddOn(actor: Actor, id: string | null, raw: unknown): Promise<Result> {
  const p = addOnSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid add-on" };
  const { serviceIds, ...fields } = p.data;
  if (!id) {
    let slug = slugify(fields.name);
    if (await db.addOn.findUnique({ where: { slug } }))
      slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
    const a = await db.addOn.create({
      data: {
        ...fields,
        slug,
        createdById: actor.id,
        services: { connect: serviceIds.map((s) => ({ id: s })) },
      },
    });
    await logAudit({
      actor,
      action: "CREATE",
      entity: "AddOn",
      entityId: a.id,
      after: { ...fields, slug, serviceIds },
    });
    await revalidatePublic([...CACHE]);
    return { ok: true, id: a.id };
  }
  const a = await db.addOn.findFirst({
    where: { id, deletedAt: null },
    include: { services: { select: { id: true } } },
  });
  if (!a) return { ok: false, error: "Add-on not found." };
  const before = {
    name: a.name,
    description: a.description,
    priceCents: a.priceCents,
    extraMinutes: a.extraMinutes,
    taxable: a.taxable,
    active: a.active,
    sortOrder: a.sortOrder,
    serviceIds: a.services.map((s) => s.id).sort(),
  };
  const diff = changedOnly(before, { ...fields, serviceIds: [...serviceIds].sort() });
  if (!diff) return { ok: true, id };
  await db.addOn.update({
    where: { id },
    data: { ...fields, services: { set: serviceIds.map((s) => ({ id: s })) } },
  });
  await logAudit({ actor, action: "UPDATE", entity: "AddOn", entityId: id, ...diff });
  await revalidatePublic([...CACHE]);
  return { ok: true, id };
}

/** Soft delete; past jobs and quotes keep their lines. */
export async function deleteAddOn(actor: Actor, id: string): Promise<Result> {
  const a = await db.addOn.findFirst({ where: { id, deletedAt: null } });
  if (!a) return { ok: false, error: "Add-on not found." };
  await db.addOn.update({
    where: { id },
    data: { deletedAt: new Date(), active: false, services: { set: [] } },
  });
  await logAudit({
    actor,
    action: "DELETE",
    entity: "AddOn",
    entityId: id,
    before: { name: a.name, priceCents: a.priceCents },
  });
  await revalidatePublic([...CACHE]);
  return { ok: true };
}
