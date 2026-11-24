"use server";

/**
 * Inventory & keys actions: permission gate + request context, then inventory/* services (zod there).
 * Anything that moves stock or keys refreshes the dashboard cache so low-stock / key alerts show at once.
 */
import { revalidatePath, revalidateTag } from "next/cache";

import { requestContext } from "@/server/auth/request-context";
import { requirePermission } from "@/server/auth/current-user";
import {
  saveEstimates,
  saveItem,
  saveLocation,
  saveSupplier,
  type estimatesSchema,
  type itemSchema,
  type locationSchema,
  type supplierSchema,
} from "@/server/services/inventory/catalog";
import {
  createKey,
  moveKey,
  type createKeySchema,
  type keyMoveSchema,
} from "@/server/services/inventory/keys";
import {
  cancelPurchaseOrder,
  receivePurchaseOrder,
  saveEquipment,
  savePurchaseOrder,
  sendPurchaseOrder,
  type equipmentSchema,
  type poSchema,
  type receiveSchema,
} from "@/server/services/inventory/purchasing";
import {
  cancelSupplyRequest,
  createSupplyRequest,
  decideSupplyRequest,
  issueSupplyRequest,
  type requestSchema,
} from "@/server/services/inventory/requests";
import { recordMovement, type movementSchema } from "@/server/services/inventory/stock";
import { db } from "@/server/db";
import { DASHBOARD_TAG } from "@/server/services/dashboard";
import { notifyLowStock } from "@/server/services/notify/office-events";
import type { z } from "zod";
import { uuidArg } from "@/lib/validation/args";

async function editor() {
  return { user: await requirePermission("inventory.edit"), ctx: await requestContext() };
}
const done = <R extends { ok: boolean }>(r: R, stockChanged = false) => {
  if (r.ok) {
    revalidatePath("/admin/inventory", "layout");
    if (stockChanged) revalidateTag(DASHBOARD_TAG);
  }
  return r;
};
/** After stock went out: email the office about anything now at/below its reorder point (once a day). */
const checkLow = async <R extends { ok: boolean }>(r: R, itemIds: string[]) => {
  if (r.ok) await notifyLowStock(itemIds);
  return r;
};

export async function recordMovementAction(input: z.input<typeof movementSchema>) {
  const { user, ctx } = await editor();
  return done(await checkLow(await recordMovement(user, input, ctx), [input.itemId]), true);
}
export async function saveItemAction(fd: FormData) {
  const { user, ctx } = await editor();
  const s = (k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string) : "");
  const file = fd.get("sds");
  const sds =
    file && typeof file === "object" && "arrayBuffer" in file && file.size > 0
      ? { name: file.name, size: file.size, bytes: new Uint8Array(await file.arrayBuffer()) }
      : null;
  const input: z.input<typeof itemSchema> = {
    id: s("id") || undefined,
    sku: s("sku"),
    name: s("name"),
    category: s("category"),
    unit: s("unit"),
    unitCost: s("unitCost"),
    reorderPoint: s("reorderPoint"),
    reorderQty: s("reorderQty"),
    supplierId: s("supplierId"),
    sdsUrl: s("sdsUrl"),
    active: fd.get("active") !== null,
  };
  return done(await saveItem(user, input, sds, ctx), true);
}
export async function saveSupplierAction(input: z.input<typeof supplierSchema>) {
  const { user, ctx } = await editor();
  return done(await saveSupplier(user, input, ctx));
}
export async function saveLocationAction(input: z.input<typeof locationSchema>) {
  const { user, ctx } = await editor();
  return done(await saveLocation(user, input, ctx));
}
export async function saveEstimatesAction(input: z.input<typeof estimatesSchema>) {
  const { user, ctx } = await editor();
  return done(await saveEstimates(user, input, ctx));
}

export async function decideRequestAction(input: {
  requestId: string;
  approve: boolean;
  note?: string;
  quantities?: Record<string, number>;
}) {
  const { user, ctx } = await editor();
  return done(await decideSupplyRequest(user, input, ctx));
}
export async function issueRequestAction(requestId: string, fromLocationId: string) {
  const { user, ctx } = await editor();
  const lines = await db.supplyRequestLine.findMany({
    where: { requestId: String(requestId) },
    select: { itemId: true },
  });
  return done(
    await checkLow(
      await issueSupplyRequest(user, String(requestId), String(fromLocationId), ctx),
      lines.map((l) => l.itemId),
    ),
    true,
  );
}

export async function savePurchaseOrderAction(input: z.input<typeof poSchema>) {
  const { user, ctx } = await editor();
  return done(await savePurchaseOrder(user, input, ctx));
}
export async function sendPurchaseOrderAction(id: string) {
  const { user, ctx } = await editor();
  return done(await sendPurchaseOrder(user, String(id), ctx));
}
export async function receivePurchaseOrderAction(input: z.input<typeof receiveSchema>) {
  const { user, ctx } = await editor();
  return done(await receivePurchaseOrder(user, input, ctx), true);
}
export async function cancelPurchaseOrderAction(id: string) {
  const { user, ctx } = await editor();
  return done(await cancelPurchaseOrder(user, uuidArg(id), ctx));
}
export async function saveEquipmentAction(input: z.input<typeof equipmentSchema>) {
  const { user, ctx } = await editor();
  return done(await saveEquipment(user, input, ctx));
}

export async function createKeyAction(input: z.input<typeof createKeySchema>) {
  const { user, ctx } = await editor();
  return done(await createKey(user, input, ctx), true);
}
export async function moveKeyAction(input: z.input<typeof keyMoveSchema>) {
  const { user, ctx } = await editor();
  const r = await moveKey(user, input, ctx);
  if (r.ok) revalidatePath("/admin/staff", "layout");
  return done(r, true);
}

// ── Staff app ──────────────────────────────────────────────────────────────────────────────────
export async function requestSuppliesAction(input: z.input<typeof requestSchema>) {
  const user = await requirePermission("inventory.request");
  const r = await createSupplyRequest(user.id, user.permissions, input, await requestContext());
  if (r.ok) revalidatePath("/staff/supplies");
  return r;
}
export async function cancelSupplyRequestAction(id: string) {
  const user = await requirePermission("inventory.request");
  const r = await cancelSupplyRequest(user.id, String(id));
  if (r.ok) revalidatePath("/staff/supplies");
  return r;
}
