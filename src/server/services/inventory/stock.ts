/**
 * Stock movements. move() is the only place StockLevel changes: it locks the level row, refuses to
 * go below zero (lib/inventory applyMovement) and appends the StockMovement ledger row in the same
 * transaction. Office operations: receive, issue to a cleaner (into their van when they have one),
 * transfer between locations, adjust with a reason, and record use on a visit.
 */
import "server-only";

import { randomUUID } from "node:crypto";

import type { Prisma, StockMovementReason } from "@prisma/client";
import { z } from "zod";

import { applyMovement } from "@/lib/inventory";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

type Tx = Prisma.TransactionClient;
type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null };
export type InvResult = { ok: true; message?: string; id?: string } | { ok: false; error: string };
export class StockError extends Error {}

export type MoveInput = {
  itemId: string;
  locationId: string;
  quantity: number;
  reason: StockMovementReason;
  unitCostCents?: number | null;
  jobId?: string | null;
  staffId?: string | null;
  purchaseOrderId?: string | null;
  transferId?: string | null;
  supplyRequestId?: string | null;
  note?: string | null;
  createdById?: string | null;
};

/** One ledger row + level update; throws StockError when the location doesn't have enough. */
export async function move(tx: Tx, m: MoveInput) {
  await tx.$executeRaw`INSERT INTO "StockLevel" ("itemId", "locationId", "quantity", "updatedAt") VALUES (${m.itemId}::uuid, ${m.locationId}::uuid, 0, now()) ON CONFLICT DO NOTHING`;
  const [level] = await tx.$queryRaw<
    { quantity: number }[]
  >`SELECT "quantity" FROM "StockLevel" WHERE "itemId" = ${m.itemId}::uuid AND "locationId" = ${m.locationId}::uuid FOR UPDATE`;
  const next = applyMovement(level?.quantity ?? 0, m.quantity);
  if (!next.ok) {
    const [item, loc] = await Promise.all([
      tx.inventoryItem.findUnique({ where: { id: m.itemId }, select: { name: true } }),
      tx.stockLocation.findUnique({ where: { id: m.locationId }, select: { name: true } }),
    ]);
    throw new StockError(
      `${item?.name ?? "Item"} at ${loc?.name ?? "that location"}: ${next.error}`,
    );
  }
  await tx.stockLevel.update({
    where: { itemId_locationId: { itemId: m.itemId, locationId: m.locationId } },
    data: { quantity: next.quantity },
  });
  return tx.stockMovement.create({
    data: {
      itemId: m.itemId,
      locationId: m.locationId,
      quantity: m.quantity,
      reason: m.reason,
      unitCostCents: m.unitCostCents ?? null,
      jobId: m.jobId ?? null,
      staffId: m.staffId ?? null,
      purchaseOrderId: m.purchaseOrderId ?? null,
      transferId: m.transferId ?? null,
      supplyRequestId: m.supplyRequestId ?? null,
      note: m.note?.slice(0, 300) ?? null,
      createdById: m.createdById ?? null,
    },
  });
}

/** The location a cleaner's supplies go to: their own van, else their team's van. */
export async function vanFor(tx: Tx | typeof db, staffId: string) {
  const own = await tx.stockLocation.findFirst({
    where: { staffId, active: true },
    select: { id: true, name: true },
  });
  if (own) return own;
  const team = await tx.teamMember.findFirst({ where: { staffId }, select: { teamId: true } });
  return team
    ? tx.stockLocation.findFirst({
        where: { teamId: team.teamId, active: true },
        select: { id: true, name: true },
      })
    : null;
}

const qty = z.coerce
  .number()
  .int("Whole numbers only")
  .refine((n) => n !== 0, "Enter a quantity");
export const movementSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("receive"),
    itemId: z.uuid(),
    locationId: z.uuid(),
    quantity: qty.pipe(z.number().positive("Receive a positive quantity")),
    unitCost: z.union([z.literal(""), z.coerce.number().min(0)]).optional(),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    kind: z.literal("issue"),
    itemId: z.uuid(),
    locationId: z.uuid(),
    staffId: z.uuid({ message: "Choose the cleaner" }),
    quantity: qty.pipe(z.number().positive()),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    kind: z.literal("transfer"),
    itemId: z.uuid(),
    locationId: z.uuid(),
    toLocationId: z.uuid({ message: "Choose where it goes" }),
    quantity: qty.pipe(z.number().positive()),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({
    kind: z.literal("adjust"),
    itemId: z.uuid(),
    locationId: z.uuid(),
    quantity: qty,
    note: z.string().trim().min(3, "Give a reason for the adjustment").max(300),
    writeOff: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal("consume"),
    itemId: z.uuid(),
    locationId: z.uuid(),
    jobNumber: z.coerce.number().int().positive("Enter the J-number"),
    quantity: qty.pipe(z.number().positive()),
    note: z.string().trim().max(300).optional(),
  }),
]);

/** Office stock operation (inventory.edit). */
export async function recordMovement(
  user: Actor,
  raw: z.input<typeof movementSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit"))
    return { ok: false, error: "You don't have permission to change stock." };
  const p = movementSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the movement." };
  const d = p.data;
  const item = await db.inventoryItem.findFirst({
    where: { id: d.itemId, deletedAt: null },
    select: { name: true, unitCostCents: true, unit: true },
  });
  if (!item) return { ok: false, error: "Item not found." };
  try {
    const summary = await db.$transaction(async (tx) => {
      const by = user.id;
      switch (d.kind) {
        case "receive": {
          const cost =
            d.unitCost === "" || d.unitCost === undefined
              ? item.unitCostCents
              : Math.round(Number(d.unitCost) * 100);
          await move(tx, {
            itemId: d.itemId,
            locationId: d.locationId,
            quantity: d.quantity,
            reason: "PURCHASE",
            unitCostCents: cost,
            note: d.note,
            createdById: by,
          });
          return `Received ${d.quantity} × ${item.name}`;
        }
        case "issue": {
          const staff = await tx.staff.findFirst({
            where: { id: d.staffId, deletedAt: null },
            select: { firstName: true },
          });
          if (!staff) throw new StockError("Cleaner not found.");
          const van = await vanFor(tx, d.staffId);
          const transferId = randomUUID();
          await move(tx, {
            itemId: d.itemId,
            locationId: d.locationId,
            quantity: -d.quantity,
            reason: "ISSUE",
            staffId: d.staffId,
            transferId,
            unitCostCents: item.unitCostCents,
            note: d.note,
            createdById: by,
          });
          if (van && van.id !== d.locationId)
            await move(tx, {
              itemId: d.itemId,
              locationId: van.id,
              quantity: d.quantity,
              reason: "ISSUE",
              staffId: d.staffId,
              transferId,
              unitCostCents: item.unitCostCents,
              note: d.note,
              createdById: by,
            });
          return `Issued ${d.quantity} × ${item.name} to ${staff.firstName}${van ? ` (${van.name})` : ""}`;
        }
        case "transfer": {
          if (d.toLocationId === d.locationId)
            throw new StockError("Choose a different destination.");
          const transferId = randomUUID();
          await move(tx, {
            itemId: d.itemId,
            locationId: d.locationId,
            quantity: -d.quantity,
            reason: "TRANSFER",
            transferId,
            note: d.note,
            createdById: by,
          });
          await move(tx, {
            itemId: d.itemId,
            locationId: d.toLocationId,
            quantity: d.quantity,
            reason: "TRANSFER",
            transferId,
            note: d.note,
            createdById: by,
          });
          return `Moved ${d.quantity} × ${item.name}`;
        }
        case "adjust":
          await move(tx, {
            itemId: d.itemId,
            locationId: d.locationId,
            quantity: d.quantity,
            reason: d.writeOff ? "WRITE_OFF" : "ADJUSTMENT",
            note: d.note,
            createdById: by,
          });
          return `Adjusted ${item.name} by ${d.quantity > 0 ? "+" : ""}${d.quantity}`;
        case "consume": {
          const job = await tx.job.findUnique({
            where: { number: d.jobNumber },
            select: { id: true },
          });
          if (!job) throw new StockError(`J-${d.jobNumber} not found.`);
          await move(tx, {
            itemId: d.itemId,
            locationId: d.locationId,
            quantity: -d.quantity,
            reason: "JOB_USAGE",
            jobId: job.id,
            unitCostCents: item.unitCostCents,
            note: d.note,
            createdById: by,
          });
          return `Recorded ${d.quantity} × ${item.name} used on J-${d.jobNumber}`;
        }
      }
    });
    await logAudit({
      actor: { id: user.id },
      action: "CREATE",
      entity: "StockMovement",
      entityId: d.itemId,
      after: { ...d },
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true, message: summary };
  } catch (err) {
    if (err instanceof StockError) return { ok: false, error: err.message };
    throw err;
  }
}
