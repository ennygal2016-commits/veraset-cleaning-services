/**
 * Catalogue: supplies (unit, cost, supplier, reorder point/qty, SDS PDF for chemicals), suppliers,
 * stock locations (warehouse/office/vans, optionally a team's van) and per-service usage estimates.
 * Reads include on-hand per location; "low" compares warehouse + office stock (not vans) to the reorder point.
 */
import "server-only";

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { isLow } from "@/lib/inventory";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { putPrivateObject, signedReadUrl } from "@/server/integrations/storage";
import { checkUpload } from "@/server/integrations/uploads";
import { logAudit } from "@/server/services/audit";
import type { FileInput } from "@/server/services/leads";

import type { InvResult } from "./stock";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null };
const DENIED: InvResult = { ok: false, error: "You don't have permission to edit the catalogue." };
const money = z.coerce
  .number()
  .min(0, "Cost can't be negative")
  .max(100_000)
  .transform((v) => Math.round(v * 100));

/** Every active item with on-hand per location and the low-stock flag. */
export async function stockOverview(f: { q?: string; category?: string; low?: boolean } = {}) {
  const [items, locations] = await Promise.all([
    db.inventoryItem.findMany({
      where: {
        deletedAt: null,
        active: true,
        ...(f.category ? { category: f.category } : {}),
        ...(f.q
          ? {
              OR: [
                { name: { contains: f.q, mode: "insensitive" } },
                { sku: { contains: f.q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: [{ category: "asc" }, { name: "asc" }],
      select: {
        id: true,
        sku: true,
        name: true,
        category: true,
        unit: true,
        unitCostCents: true,
        reorderPoint: true,
        reorderQty: true,
        sdsKey: true,
        sdsUrl: true,
        supplier: { select: { id: true, name: true } },
        levels: { select: { locationId: true, quantity: true } },
      },
    }),
    db.stockLocation.findMany({
      where: { active: true },
      orderBy: [{ type: "desc" }, { name: "asc" }],
      select: { id: true, name: true, type: true, staff: { select: { firstName: true } } },
    }),
  ]);
  // Low stock is judged on what's left to hand out (warehouse + office); stock already in vans is in use.
  const shelf = new Set(locations.filter((l) => l.type !== "VAN").map((l) => l.id));
  const rows = items.map((i) => {
    const onHand = i.levels.reduce((s, l) => s + l.quantity, 0);
    const available = i.levels
      .filter((l) => shelf.has(l.locationId))
      .reduce((s, l) => s + l.quantity, 0);
    return {
      ...i,
      onHand,
      available,
      low: isLow(available, i.reorderPoint),
      byLocation: Object.fromEntries(i.levels.map((l) => [l.locationId, l.quantity])) as Record<
        string,
        number
      >,
    };
  });
  return {
    rows: f.low ? rows.filter((r) => r.low) : rows,
    locations,
    categories: [...new Set(items.map((i) => i.category))],
    lowCount: rows.filter((r) => r.low).length,
  };
}

export async function itemDetail(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const item = await db.inventoryItem.findFirst({
    where: { id, deletedAt: null },
    include: {
      supplier: true,
      levels: { include: { location: { select: { name: true } } } },
      estimates: true,
      movements: {
        orderBy: { occurredAt: "desc" },
        take: 50,
        include: {
          location: { select: { name: true } },
          staff: { select: { firstName: true, lastName: true } },
          job: { select: { id: true, number: true } },
          purchaseOrder: { select: { id: true, number: true } },
        },
      },
    },
  });
  if (!item) return null;
  return {
    ...item,
    sdsHref: item.sdsKey
      ? await signedReadUrl(item.sdsKey, 600, item.sdsName ?? `${item.sku}-SDS.pdf`)
      : item.sdsUrl,
  };
}

export const itemSchema = z.object({
  id: z.uuid().optional(),
  sku: z
    .string()
    .trim()
    .min(2, "Add a SKU")
    .max(30)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2, "Name the item").max(120),
  category: z.string().trim().min(2, "Choose a category").max(60),
  unit: z.string().trim().min(1, "Say what one unit is (bottle, pack…)").max(40),
  unitCost: money,
  reorderPoint: z.coerce.number().int().min(0).max(10_000),
  reorderQty: z.coerce.number().int().min(0).max(10_000),
  supplierId: z.union([z.uuid(), z.literal("")]).optional(),
  sdsUrl: z.union([z.literal(""), z.url("Enter a full link (https://…)")]).optional(),
  active: z.boolean().default(true),
});

/** Create/update an item; an SDS PDF upload replaces the previous one. */
export async function saveItem(
  user: Actor,
  raw: z.input<typeof itemSchema>,
  sds: FileInput | null,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const p = itemSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the item." };
  const d = p.data;
  const clash = await db.inventoryItem.findFirst({
    where: { sku: d.sku, ...(d.id ? { id: { not: d.id } } : {}) },
    select: { id: true },
  });
  if (clash) return { ok: false, error: "Another item already uses that SKU." };
  const id = d.id ?? randomUUID();
  let sdsKey: string | undefined;
  if (sds) {
    const c = checkUpload("sds", sds);
    if (!c.ok) return { ok: false, error: `SDS: ${c.error}` };
    sdsKey = `inventory/${id}/sds-${randomUUID().slice(0, 8)}.pdf`;
    await putPrivateObject(sdsKey, sds.bytes, c.contentType);
  }
  const data = {
    sku: d.sku,
    name: d.name,
    category: d.category,
    unit: d.unit,
    unitCostCents: d.unitCost,
    reorderPoint: d.reorderPoint,
    reorderQty: d.reorderQty,
    supplierId: d.supplierId || null,
    sdsUrl: d.sdsUrl || null,
    active: d.active,
    ...(sdsKey ? { sdsKey, sdsName: sds!.name.slice(0, 120) } : {}),
  };
  if (d.id) {
    const { count } = await db.inventoryItem.updateMany({
      where: { id: d.id, deletedAt: null },
      data,
    });
    if (!count) return { ok: false, error: "Item not found." };
  } else await db.inventoryItem.create({ data: { id, ...data, createdById: user.id } });
  await logAudit({
    actor: { id: user.id },
    action: d.id ? "UPDATE" : "CREATE",
    entity: "InventoryItem",
    entityId: id,
    after: { ...data, sds: Boolean(sdsKey) },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, id, message: d.id ? "Item saved" : "Item added" };
}

export const supplierSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2).max(120),
  contactName: z.string().trim().max(120).optional(),
  email: z.union([z.literal(""), z.email("Check the email")]).optional(),
  phone: z.string().trim().max(30).optional(),
  website: z.union([z.literal(""), z.url()]).optional(),
  accountNumber: z.string().trim().max(60).optional(),
});

export async function saveSupplier(
  user: Actor,
  raw: z.input<typeof supplierSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const p = supplierSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the supplier." };
  const { id, ...rest } = p.data;
  const data = Object.fromEntries(
    Object.entries(rest).map(([k, v]) => [k, v === "" ? null : v]),
  ) as typeof rest;
  const s = id
    ? await db.supplier.update({ where: { id }, data })
    : await db.supplier.create({ data: { ...data, name: rest.name, createdById: user.id } });
  await logAudit({
    actor: { id: user.id },
    action: id ? "UPDATE" : "CREATE",
    entity: "Supplier",
    entityId: s.id,
    after: data,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, id: s.id, message: "Supplier saved" };
}

export const locationSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2).max(60),
  type: z.enum(["WAREHOUSE", "OFFICE", "VAN"]),
  staffId: z.union([z.uuid(), z.literal("")]).optional(),
  teamId: z.union([z.uuid(), z.literal("")]).optional(),
  active: z.boolean().default(true),
});

export async function saveLocation(
  user: Actor,
  raw: z.input<typeof locationSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const p = locationSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the location." };
  const d = p.data;
  if (
    !d.active &&
    d.id &&
    (await db.stockLevel.count({ where: { locationId: d.id, quantity: { gt: 0 } } }))
  )
    return { ok: false, error: "Move the stock out before closing this location." };
  const data = {
    name: d.name,
    type: d.type,
    staffId: d.type === "VAN" ? d.staffId || null : null,
    teamId: d.type === "VAN" ? d.teamId || null : null,
    active: d.active,
  };
  if (
    await db.stockLocation.findFirst({
      where: { name: d.name, ...(d.id ? { id: { not: d.id } } : {}) },
    })
  )
    return { ok: false, error: "A location with that name exists." };
  const l = d.id
    ? await db.stockLocation.update({ where: { id: d.id }, data })
    : await db.stockLocation.create({ data });
  await logAudit({
    actor: { id: user.id },
    action: d.id ? "UPDATE" : "CREATE",
    entity: "StockLocation",
    entityId: l.id,
    after: data,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, id: l.id, message: "Location saved" };
}

export const estimatesSchema = z.object({
  serviceId: z.uuid(),
  lines: z
    .array(z.object({ itemId: z.uuid(), milliUnits: z.number().int().min(0).max(100_000) }))
    .max(100),
});

/** Replace a service's usage estimates (0 removes a line). */
export async function saveEstimates(
  user: Actor,
  raw: z.input<typeof estimatesSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const p = estimatesSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the estimates." };
  const { serviceId, lines } = p.data;
  await db.$transaction([
    db.serviceSupplyEstimate.deleteMany({ where: { serviceId } }),
    db.serviceSupplyEstimate.createMany({
      data: lines
        .filter((l) => l.milliUnits > 0)
        .map((l) => ({ serviceId, itemId: l.itemId, milliUnits: l.milliUnits })),
    }),
  ]);
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "ServiceSupplyEstimate",
    entityId: serviceId,
    after: { lines: lines.filter((l) => l.milliUnits > 0).length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, message: "Usage estimates saved" };
}
