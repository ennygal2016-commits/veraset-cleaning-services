/**
 * Checklist templates per service, grouped by room. The editor saves the whole ordered list at once:
 * existing items are updated, new ones created, missing ones deleted (visits keep their own snapshot
 * in JobChecklistResult, so history never changes). Properties can override with their own copy
 * (ChecklistTemplate.propertyId set + Property.checklistTemplateId), which the staff app prefers.
 */
import "server-only";

import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null };
type Result = { ok: true; id?: string; message?: string } | { ok: false; error: string };
const DENIED: Result = { ok: false, error: "You don't have permission to edit checklists." };

export async function listTemplates() {
  return db.checklistTemplate.findMany({
    where: { deletedAt: null, propertyId: null },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      description: true,
      active: true,
      updatedAt: true,
      service: { select: { name: true } },
      defaultFor: { select: { name: true } },
      _count: { select: { items: true, properties: true } },
      items: { select: { requiresPhoto: true, room: true } },
    },
  });
}

export async function getTemplate(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const t = await db.checklistTemplate.findFirst({
    where: { id, deletedAt: null },
    include: {
      items: { orderBy: { sortOrder: "asc" } },
      defaultFor: { select: { id: true, name: true } },
    },
  });
  if (!t) return null;
  const property = t.propertyId
    ? await db.property.findUnique({
        where: { id: t.propertyId },
        select: {
          id: true,
          line1: true,
          city: true,
          clientId: true,
          client: { select: { displayName: true } },
        },
      })
    : null;
  return { ...t, property };
}

const itemSchema = z.object({
  id: z.uuid().optional(),
  room: z.string().trim().min(1, "Every task needs a room").max(60),
  label: z.string().trim().min(2, "Every task needs a label").max(200),
  requiresPhoto: z.boolean().default(false),
  isAddOn: z.boolean().default(false),
});
export const templateSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Name the checklist").max(80),
  description: z.string().trim().max(300).optional(),
  serviceId: z.union([z.uuid(), z.literal("")]).optional(),
  active: z.boolean().default(true),
  /** Make this the service's default checklist */
  isDefault: z.boolean().default(false),
  items: z.array(itemSchema).min(1, "Add at least one task").max(200),
});

export async function saveTemplate(
  user: Actor,
  raw: z.input<typeof templateSchema>,
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "quality.edit")) return DENIED;
  const p = templateSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the checklist." };
  const d = p.data;
  const existing = d.id
    ? await db.checklistTemplate.findFirst({
        where: { id: d.id, deletedAt: null },
        include: { items: { select: { id: true } } },
      })
    : null;
  if (d.id && !existing) return { ok: false, error: "Checklist not found." };
  const keep = new Set(existing?.items.map((i) => i.id));
  if (d.items.some((i) => i.id && !keep.has(i.id)))
    return { ok: false, error: "A task doesn't belong to this checklist. Reload and try again." };
  const id = await db.$transaction(async (tx) => {
    const data = {
      name: d.name,
      description: d.description || null,
      serviceId: existing?.propertyId ? existing.serviceId : d.serviceId || null,
      active: d.active,
    };
    const t = existing
      ? await tx.checklistTemplate.update({ where: { id: existing.id }, data })
      : await tx.checklistTemplate.create({ data: { ...data, createdById: user.id } });
    const sent = new Set(d.items.flatMap((i) => (i.id ? [i.id] : [])));
    await tx.checklistItem.deleteMany({ where: { templateId: t.id, id: { notIn: [...sent] } } });
    for (const [sortOrder, i] of d.items.entries()) {
      const row = {
        room: i.room,
        label: i.label,
        requiresPhoto: i.requiresPhoto,
        isAddOn: i.isAddOn,
        sortOrder,
      };
      if (i.id) await tx.checklistItem.update({ where: { id: i.id }, data: row });
      else await tx.checklistItem.create({ data: { ...row, templateId: t.id } });
    }
    if (d.isDefault && t.serviceId && !existing?.propertyId)
      await tx.service.update({ where: { id: t.serviceId }, data: { checklistTemplateId: t.id } });
    await logAudit(
      {
        actor: { id: user.id },
        action: existing ? "UPDATE" : "CREATE",
        entity: "ChecklistTemplate",
        entityId: t.id,
        after: {
          name: d.name,
          items: d.items.length,
          photoRequired: d.items.filter((i) => i.requiresPhoto).length,
          default: d.isDefault,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return t.id;
  });
  return {
    ok: true,
    id,
    message: "Checklist saved. New visits use it; visits already started keep their copy.",
  };
}

export async function archiveTemplate(user: Actor, id: string, ctx: Ctx = {}): Promise<Result> {
  if (!can(user, "quality.edit")) return DENIED;
  const t = await db.checklistTemplate.findFirst({
    where: { id, deletedAt: null },
    include: { defaultFor: { select: { name: true } } },
  });
  if (!t) return { ok: false, error: "Checklist not found." };
  if (t.defaultFor.length)
    return {
      ok: false,
      error: `It's the default for ${t.defaultFor.map((s) => s.name).join(", ")}. Choose another default first.`,
    };
  await db.checklistTemplate.update({
    where: { id },
    data: { active: false, deletedAt: new Date() },
  });
  await db.property.updateMany({
    where: { checklistTemplateId: id },
    data: { checklistTemplateId: null },
  });
  await logAudit({
    actor: { id: user.id },
    action: "DELETE",
    entity: "ChecklistTemplate",
    entityId: id,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, message: "Checklist archived" };
}

/** Copy the property's current checklist (or its service default) into a property-only template. */
export async function customiseForProperty(
  user: Actor,
  propertyId: string,
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "quality.edit")) return DENIED;
  const prop = await db.property.findFirst({
    where: { id: propertyId, deletedAt: null },
    select: {
      id: true,
      line1: true,
      checklistTemplateId: true,
      client: { select: { displayName: true } },
      plans: {
        where: { status: "ACTIVE" },
        take: 1,
        select: { service: { select: { id: true, checklistTemplateId: true } } },
      },
    },
  });
  if (!prop) return { ok: false, error: "Property not found." };
  const current = prop.checklistTemplateId
    ? await db.checklistTemplate.findUnique({
        where: { id: prop.checklistTemplateId },
        select: { propertyId: true },
      })
    : null;
  if (current?.propertyId === prop.id)
    return {
      ok: true,
      id: prop.checklistTemplateId!,
      message: "This property already has its own checklist.",
    };
  const fallback = await db.service.findFirst({
    where: { slug: "regular-cleaning" },
    select: { id: true, checklistTemplateId: true },
  });
  const sourceId =
    prop.checklistTemplateId ??
    prop.plans[0]?.service.checklistTemplateId ??
    fallback?.checklistTemplateId;
  const source = sourceId
    ? await db.checklistTemplate.findUnique({
        where: { id: sourceId },
        include: { items: { orderBy: { sortOrder: "asc" } } },
      })
    : null;
  if (!source) return { ok: false, error: "No checklist to start from. Create a template first." };
  const id = await db.$transaction(async (tx) => {
    const t = await tx.checklistTemplate.create({
      data: {
        name: `${prop.client.displayName} · ${prop.line1}`.slice(0, 80),
        description: `Customised from "${source.name}"`,
        serviceId: source.serviceId,
        propertyId: prop.id,
        createdById: user.id,
        items: {
          create: source.items.map((i) => ({
            room: i.room,
            label: i.label,
            requiresPhoto: i.requiresPhoto,
            isAddOn: i.isAddOn,
            sortOrder: i.sortOrder,
          })),
        },
      },
    });
    await tx.property.update({ where: { id: prop.id }, data: { checklistTemplateId: t.id } });
    await logAudit(
      {
        actor: { id: user.id },
        action: "CREATE",
        entity: "ChecklistTemplate",
        entityId: t.id,
        after: { propertyId: prop.id, from: source.id },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return t.id;
  });
  return { ok: true, id, message: "Property checklist created. Edit it to match this home." };
}

/** Back to the service default: the property's own copy is archived. */
export async function resetPropertyChecklist(
  user: Actor,
  propertyId: string,
  ctx: Ctx = {},
): Promise<Result> {
  if (!can(user, "quality.edit")) return DENIED;
  const prop = await db.property.findFirst({
    where: { id: propertyId },
    select: { checklistTemplateId: true },
  });
  if (!prop) return { ok: false, error: "Property not found." };
  await db.$transaction([
    db.property.update({ where: { id: propertyId }, data: { checklistTemplateId: null } }),
    db.checklistTemplate.updateMany({
      where: { propertyId, deletedAt: null },
      data: { deletedAt: new Date(), active: false },
    }),
  ]);
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Property",
    entityId: propertyId,
    after: { checklist: "service default" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, message: "This property uses the service checklist again." };
}
