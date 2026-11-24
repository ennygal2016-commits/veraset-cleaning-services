/**
 * Purchase orders (draft → sent → partially received / received, or cancelled) and equipment.
 * Receiving adds stock to the chosen location (PURCHASE movements linked to the PO, at the PO cost).
 * "Draft from low stock" pre-fills a supplier's items at or below their reorder point.
 */
import "server-only";

import { z } from "zod";

import { poNumber, poStatusAfterReceive, poTotal, reorderSuggestion } from "@/lib/inventory";
import { formatCents } from "@/lib/money";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { logAudit } from "@/server/services/audit";
import { nextSequence } from "@/server/services/billing/settings";

import { move, StockError, type InvResult } from "./stock";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
const DENIED: InvResult = {
  ok: false,
  error: "You don't have permission to manage purchase orders.",
};

export async function listPurchaseOrders() {
  return db.purchaseOrder.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { supplier: { select: { name: true } }, _count: { select: { lines: true } } },
  });
}

export async function purchaseOrderDetail(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  return db.purchaseOrder.findFirst({
    where: { id, deletedAt: null },
    include: {
      supplier: true,
      lines: { include: { item: { select: { id: true, sku: true, name: true, unit: true } } } },
      movements: {
        select: {
          id: true,
          quantity: true,
          occurredAt: true,
          item: { select: { name: true } },
          location: { select: { name: true } },
        },
        orderBy: { occurredAt: "desc" },
      },
    },
  });
}

/** Low-stock items for a supplier with the suggested quantity. */
export async function reorderList(supplierId?: string) {
  const items = await db.inventoryItem.findMany({
    where: {
      active: true,
      deletedAt: null,
      reorderPoint: { gt: 0 },
      ...(supplierId ? { supplierId } : {}),
    },
    select: {
      id: true,
      name: true,
      sku: true,
      unitCostCents: true,
      reorderPoint: true,
      reorderQty: true,
      supplierId: true,
      levels: {
        where: { location: { type: { not: "VAN" }, active: true } },
        select: { quantity: true },
      },
    },
  });
  return items
    .map((i) => ({ ...i, onHand: i.levels.reduce((s, l) => s + l.quantity, 0) }))
    .map((i) => ({ ...i, suggested: reorderSuggestion(i.onHand, i.reorderPoint, i.reorderQty) }))
    .filter((i) => i.suggested > 0);
}

export const poSchema = z.object({
  id: z.uuid().optional(),
  supplierId: z.uuid({ message: "Choose a supplier" }),
  expectedOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  notes: z.string().trim().max(1000).optional(),
  lines: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: z.coerce.number().int().min(1).max(10_000),
        unitCost: z.coerce.number().min(0).max(100_000),
      }),
    )
    .min(1, "Add at least one item")
    .max(100),
});

export async function savePurchaseOrder(
  user: Actor,
  raw: z.input<typeof poSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const p = poSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the order." };
  const d = p.data;
  const lines = d.lines.map((l) => ({
    itemId: l.itemId,
    quantity: l.quantity,
    unitCostCents: Math.round(l.unitCost * 100),
  }));
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length)
    return { ok: false, error: "Each item once per order." };
  const data = {
    supplierId: d.supplierId,
    expectedOn: d.expectedOn ? new Date(`${d.expectedOn}T00:00:00Z`) : null,
    notes: d.notes || null,
    totalCents: poTotal(lines),
  };
  const po = await db
    .$transaction(async (tx) => {
      if (d.id) {
        const cur = await tx.purchaseOrder.findFirst({ where: { id: d.id, deletedAt: null } });
        if (!cur || cur.status !== "DRAFT")
          throw new StockError("Only draft orders can be edited.");
        await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: d.id } });
        return tx.purchaseOrder.update({
          where: { id: d.id },
          data: { ...data, lines: { create: lines } },
        });
      }
      return tx.purchaseOrder.create({
        data: {
          ...data,
          number: poNumber(await nextSequence(tx, "purchase_order")),
          createdById: user.id,
          lines: { create: lines },
        },
      });
    })
    .catch((e) => (e instanceof StockError ? e : Promise.reject(e)));
  if (po instanceof StockError) return { ok: false, error: po.message };
  await logAudit({
    actor: { id: user.id },
    action: d.id ? "UPDATE" : "CREATE",
    entity: "PurchaseOrder",
    entityId: po.id,
    after: { number: po.number, lines: lines.length, totalCents: data.totalCents },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, id: po.id, message: `${po.number} saved as a draft` };
}

/** DRAFT → SENT and email the supplier the order (when they have an email). */
export async function sendPurchaseOrder(
  user: Actor,
  id: string,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const po = await purchaseOrderDetail(id);
  if (!po || po.status !== "DRAFT") return { ok: false, error: "Only drafts can be sent." };
  const company = ((await db.setting.findUnique({ where: { key: "company.profile" } }))?.value ??
    {}) as { name?: string; phone?: string; email?: string };
  const now = ctx.now ?? new Date();
  await db.purchaseOrder.update({ where: { id }, data: { status: "SENT", orderedAt: now } });
  let emailed = false;
  if (po.supplier.email) {
    const rows = po.lines.map(
      (l) =>
        `${l.quantity} × ${l.item.name} (${l.item.sku}) @ ${formatCents(l.unitCostCents)} = ${formatCents(l.quantity * l.unitCostCents)}`,
    );
    await sendEmail({
      to: po.supplier.email,
      replyTo: company.email,
      subject: `Purchase order ${po.number} from ${company.name ?? "Brightnest"}`,
      tag: "purchase-order",
      text: [
        `Hello${po.supplier.contactName ? ` ${po.supplier.contactName}` : ""},`,
        "",
        `Please supply the following (${po.number}${po.supplier.accountNumber ? `, account ${po.supplier.accountNumber}` : ""}):`,
        "",
        ...rows,
        "",
        `Total (before tax): ${formatCents(po.totalCents)}`,
        po.expectedOn ? `Needed by: ${po.expectedOn.toISOString().slice(0, 10)}` : "",
        po.notes ?? "",
        "",
        company.name ?? "Brightnest",
        company.phone ?? "",
      ]
        .filter((x) => x !== undefined)
        .join("\n"),
      html: `<p>Please supply the following (${po.number}):</p><ul>${rows.map((r) => `<li>${r.replace(/[<>&]/g, "")}</li>`).join("")}</ul><p><strong>Total (before tax): ${formatCents(po.totalCents)}</strong></p>`,
    });
    emailed = true;
  }
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "PurchaseOrder",
    entityId: id,
    after: { status: "SENT", emailed },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return {
    ok: true,
    message: emailed
      ? `${po.number} emailed to ${po.supplier.name}`
      : `${po.number} marked as sent (the supplier has no email on file)`,
  };
}

export const receiveSchema = z.object({
  id: z.uuid(),
  locationId: z.uuid({ message: "Choose where it goes" }),
  received: z.record(z.string(), z.coerce.number().int().min(0).max(10_000)),
});

/** Receive some or all of each line into a location; stock and the PO status update together. */
export async function receivePurchaseOrder(
  user: Actor,
  raw: z.input<typeof receiveSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const p = receiveSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check what arrived." };
  const now = ctx.now ?? new Date();
  try {
    const status = await db.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findFirst({
        where: { id: p.data.id, deletedAt: null },
        include: { lines: true },
      });
      if (!po || !["SENT", "PARTIALLY_RECEIVED"].includes(po.status))
        throw new StockError("Only sent orders can be received.");
      let any = false;
      for (const l of po.lines) {
        const q = p.data.received[l.id] ?? 0; // over-deliveries are recorded as received
        if (!q) continue;
        any = true;
        await move(tx, {
          itemId: l.itemId,
          locationId: p.data.locationId,
          quantity: q,
          reason: "PURCHASE",
          unitCostCents: l.unitCostCents,
          purchaseOrderId: po.id,
          note: po.number,
          createdById: user.id,
        });
        await tx.purchaseOrderLine.update({
          where: { id: l.id },
          data: { receivedQuantity: { increment: q } },
        });
        // Keep the catalogue cost current with what was paid.
        await tx.inventoryItem.update({
          where: { id: l.itemId },
          data: { unitCostCents: l.unitCostCents },
        });
      }
      if (!any) throw new StockError("Enter how many of each item arrived.");
      const lines = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: po.id } });
      const next = poStatusAfterReceive(lines);
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: next, receivedAt: next === "RECEIVED" ? now : null },
      });
      return next;
    });
    await logAudit({
      actor: { id: user.id },
      action: "UPDATE",
      entity: "PurchaseOrder",
      entityId: p.data.id,
      after: { received: p.data.received, status },
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return {
      ok: true,
      message:
        status === "RECEIVED"
          ? "Order received in full; stock updated"
          : "Partial delivery recorded; stock updated",
    };
  } catch (err) {
    if (err instanceof StockError) return { ok: false, error: err.message };
    throw err;
  }
}

export async function cancelPurchaseOrder(
  user: Actor,
  id: string,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit")) return DENIED;
  const { count } = await db.purchaseOrder.updateMany({
    where: { id, status: { in: ["DRAFT", "SENT"] } },
    data: { status: "CANCELLED" },
  });
  if (count)
    await logAudit({
      actor: { id: user.id },
      action: "UPDATE",
      entity: "PurchaseOrder",
      entityId: id,
      after: { status: "CANCELLED" },
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  return count
    ? { ok: true, message: "Order cancelled" }
    : { ok: false, error: "Only drafts or sent orders with nothing received can be cancelled." };
}

// ── Equipment ────────────────────────────────────────────────────────────────────────────────────
export async function listEquipment() {
  return db.equipment.findMany({
    where: { deletedAt: null },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    include: {
      holder: { select: { id: true, firstName: true, lastName: true } },
      location: { select: { name: true } },
    },
  });
}

export const equipmentSchema = z.object({
  id: z.uuid().optional(),
  serialNumber: z.string().trim().min(2, "Add the serial number").max(60),
  name: z.string().trim().min(2).max(120),
  type: z.string().trim().min(2).max(60),
  status: z.enum(["AVAILABLE", "ISSUED", "IN_REPAIR", "RETIRED"]),
  holderStaffId: z.union([z.uuid(), z.literal("")]).optional(),
  locationId: z.union([z.uuid(), z.literal("")]).optional(),
  purchasedOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  cost: z.union([z.literal(""), z.coerce.number().min(0).max(1_000_000)]).optional(),
  notes: z.string().trim().max(1000).optional(),
  /** Optional maintenance entry added with this save */
  maintenanceNote: z.string().trim().max(300).optional(),
  maintenanceCost: z.union([z.literal(""), z.coerce.number().min(0).max(100_000)]).optional(),
});

export async function saveEquipment(
  user: Actor,
  raw: z.input<typeof equipmentSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit"))
    return { ok: false, error: "You don't have permission to edit equipment." };
  const p = equipmentSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the equipment." };
  const d = p.data;
  if (d.status === "ISSUED" && !d.holderStaffId) return { ok: false, error: "Choose who has it." };
  if (
    await db.equipment.findFirst({
      where: { serialNumber: d.serialNumber, ...(d.id ? { id: { not: d.id } } : {}) },
    })
  )
    return { ok: false, error: "That serial number is already registered." };
  const today = new Date().toISOString().slice(0, 10);
  const existing = d.id
    ? await db.equipment.findFirst({ where: { id: d.id, deletedAt: null } })
    : null;
  if (d.id && !existing) return { ok: false, error: "Equipment not found." };
  const log = [
    ...((existing?.maintenanceLog as { date: string; note: string; costCents?: number }[] | null) ??
      []),
  ];
  if (d.maintenanceNote)
    log.unshift({
      date: today,
      note: d.maintenanceNote,
      ...(d.maintenanceCost ? { costCents: Math.round(Number(d.maintenanceCost) * 100) } : {}),
    });
  const data = {
    serialNumber: d.serialNumber,
    name: d.name,
    type: d.type,
    status: d.status,
    holderStaffId: d.status === "ISSUED" ? d.holderStaffId || null : null,
    locationId: d.status === "ISSUED" ? null : d.locationId || null,
    purchasedOn: d.purchasedOn ? new Date(`${d.purchasedOn}T00:00:00Z`) : null,
    costCents: d.cost === "" || d.cost === undefined ? null : Math.round(Number(d.cost) * 100),
    notes: d.notes || null,
    maintenanceLog: log,
    ...(d.maintenanceNote ? { lastServicedOn: new Date(`${today}T00:00:00Z`) } : {}),
  };
  const e = d.id
    ? await db.equipment.update({ where: { id: d.id }, data })
    : await db.equipment.create({ data: { ...data, createdById: user.id } });
  await logAudit({
    actor: { id: user.id },
    action: d.id ? "UPDATE" : "CREATE",
    entity: "Equipment",
    entityId: e.id,
    before: existing ? { status: existing.status, holder: existing.holderStaffId } : undefined,
    after: {
      status: data.status,
      holder: data.holderStaffId,
      maintenance: d.maintenanceNote ?? null,
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true, id: e.id, message: "Equipment saved" };
}
