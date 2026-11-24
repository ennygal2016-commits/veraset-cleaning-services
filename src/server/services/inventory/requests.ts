/**
 * Supply requests: cleaners ask from the staff app (inventory.request), the office approves (optionally
 * fewer), denies with a reason, and issues — stock leaves the chosen location and lands in the
 * cleaner's van when they have one (stock.ts move(), so it can't go negative). The cleaner is
 * notified at each step (in-app + push → /staff/supplies).
 */
import "server-only";

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { notifyStaff, notifyUser } from "@/server/services/notifications";

import { move, StockError, vanFor, type InvResult } from "./stock";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };

export const requestSchema = z.object({
  lines: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: z.coerce.number().int().min(1, "At least 1").max(50, "At most 50 of one item"),
      }),
    )
    .min(1, "Choose at least one item")
    .max(20),
  note: z.string().trim().max(500).optional(),
});

/** Catalogue a cleaner can request from. */
export async function requestableItems() {
  return db.inventoryItem.findMany({
    where: { active: true, deletedAt: null },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    select: { id: true, name: true, unit: true, category: true },
  });
}

export async function createSupplyRequest(
  userId: string,
  permissions: Actor["permissions"],
  raw: z.input<typeof requestSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can({ permissions }, "inventory.request"))
    return { ok: false, error: "You can't request supplies." };
  const p = requestSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the request." };
  const staff = await db.staff.findUnique({
    where: { userId },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!staff) return { ok: false, error: "No staff profile." };
  const merged = new Map<string, number>();
  for (const l of p.data.lines) merged.set(l.itemId, (merged.get(l.itemId) ?? 0) + l.quantity);
  const found = await db.inventoryItem.count({
    where: { id: { in: [...merged.keys()] }, active: true, deletedAt: null },
  });
  if (found !== merged.size) return { ok: false, error: "One of those items isn't available." };
  const pending = await db.supplyRequest.count({ where: { staffId: staff.id, status: "PENDING" } });
  if (pending >= 5)
    return {
      ok: false,
      error: "You already have 5 requests waiting. The office will get to them soon.",
    };
  const van = await vanFor(db, staff.id);
  const r = await db.supplyRequest.create({
    data: {
      staffId: staff.id,
      note: p.data.note || null,
      toLocationId: van?.id ?? null,
      lines: { create: [...merged].map(([itemId, quantity]) => ({ itemId, quantity })) },
    },
  });
  await logAudit({
    actor: { id: userId },
    action: "CREATE",
    entity: "SupplyRequest",
    entityId: r.id,
    after: { lines: merged.size },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  await notifyStaff({
    permission: "inventory.edit",
    title: `Supply request SR-${r.number} from ${staff.firstName} ${staff.lastName}`,
    body: `${merged.size} item${merged.size === 1 ? "" : "s"}${p.data.note ? ` · ${p.data.note.slice(0, 100)}` : ""}`,
  });
  return { ok: true, id: r.id, message: `Request SR-${r.number} sent to the office` };
}

export async function cancelSupplyRequest(userId: string, requestId: string): Promise<InvResult> {
  const staff = await db.staff.findUnique({ where: { userId }, select: { id: true } });
  if (!staff || !z.uuid().safeParse(requestId).success)
    return { ok: false, error: "Request not found." };
  const { count } = await db.supplyRequest.updateMany({
    where: { id: requestId, staffId: staff.id, status: "PENDING" },
    data: { status: "CANCELLED" },
  });
  if (count)
    await logAudit({
      actor: { id: userId },
      action: "UPDATE",
      entity: "SupplyRequest",
      entityId: requestId,
      after: { status: "CANCELLED" },
    });
  return count
    ? { ok: true, message: "Request cancelled" }
    : { ok: false, error: "Only waiting requests can be cancelled." };
}

export async function mySupplyRequests(userId: string) {
  return db.supplyRequest.findMany({
    where: { staff: { userId } },
    orderBy: { createdAt: "desc" },
    take: 30,
    include: { lines: { include: { item: { select: { name: true, unit: true } } } } },
  });
}

export async function listSupplyRequests(status: "open" | "all" = "open") {
  const rows = await db.supplyRequest.findMany({
    where: status === "open" ? { status: { in: ["PENDING", "APPROVED"] } } : {},
    orderBy: [{ createdAt: "desc" }],
    take: 100,
    include: {
      staff: { select: { id: true, firstName: true, lastName: true } },
      lines: {
        include: {
          item: {
            select: {
              id: true,
              name: true,
              unit: true,
              levels: { select: { locationId: true, quantity: true } },
            },
          },
        },
      },
    },
  });
  return rows;
}
export type SupplyRequestRow = Awaited<ReturnType<typeof listSupplyRequests>>[number];

const decideSchema = z.object({
  requestId: z.uuid(),
  approve: z.boolean(),
  note: z.string().trim().max(300).optional(),
  quantities: z.record(z.string(), z.coerce.number().int().min(0).max(50)).optional(),
});

/** Approve (optionally fewer of each line; 0 drops a line) or deny with a reason. */
export async function decideSupplyRequest(
  user: Actor,
  raw: z.input<typeof decideSchema>,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit"))
    return { ok: false, error: "You don't have permission to approve supply requests." };
  const p = decideSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the decision." };
  const d = p.data;
  if (!d.approve && !d.note) return { ok: false, error: "Give a reason for denying the request." };
  const r = await db.supplyRequest.findUnique({
    where: { id: d.requestId },
    include: { lines: true, staff: { select: { userId: true } } },
  });
  if (!r || r.status !== "PENDING")
    return { ok: false, error: "Only waiting requests can be decided." };
  const approved = r.lines.map((l) => ({
    id: l.id,
    q: Math.min(l.quantity, d.quantities?.[l.id] ?? l.quantity),
  }));
  if (d.approve && approved.every((l) => l.q === 0))
    return { ok: false, error: "Approve at least one item, or deny the request." };
  const now = ctx.now ?? new Date();
  const decided = await db.$transaction(async (tx) => {
    const { count } = await tx.supplyRequest.updateMany({
      where: { id: r.id, status: "PENDING" },
      data: {
        status: d.approve ? "APPROVED" : "DENIED",
        decidedById: user.id,
        decidedAt: now,
        decisionNote: d.note || null,
      },
    });
    if (!count) return false;
    if (d.approve)
      for (const l of approved)
        await tx.supplyRequestLine.update({ where: { id: l.id }, data: { approvedQuantity: l.q } });
    return true;
  });
  if (!decided) return { ok: false, error: "The request changed. Refresh and try again." };
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "SupplyRequest",
    entityId: r.id,
    after: { status: d.approve ? "APPROVED" : "DENIED", approved },
    reason: d.note,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  await notifyUser(r.staff.userId, {
    title: d.approve
      ? `Supplies approved (SR-${r.number})`
      : `Supply request SR-${r.number} declined`,
    body: d.approve ? "The office will issue them to you." : (d.note ?? ""),
    href: "/staff/supplies",
  });
  return { ok: true, message: d.approve ? `SR-${r.number} approved` : `SR-${r.number} declined` };
}

/** Issue an approved request from a stock location; refuses (nothing moves) if any line is short. */
export async function issueSupplyRequest(
  user: Actor,
  requestId: string,
  fromLocationId: string,
  ctx: Ctx = {},
): Promise<InvResult> {
  if (!can(user, "inventory.edit"))
    return { ok: false, error: "You don't have permission to issue supplies." };
  if (!z.uuid().safeParse(requestId).success || !z.uuid().safeParse(fromLocationId).success)
    return { ok: false, error: "Choose where the supplies come from." };
  const r = await db.supplyRequest.findUnique({
    where: { id: requestId },
    include: {
      lines: { include: { item: { select: { name: true, unitCostCents: true } } } },
      staff: { select: { id: true, userId: true, firstName: true } },
    },
  });
  if (!r || r.status !== "APPROVED")
    return { ok: false, error: "Approve the request before issuing it." };
  const now = ctx.now ?? new Date();
  try {
    await db.$transaction(async (tx) => {
      const { count } = await tx.supplyRequest.updateMany({
        where: { id: r.id, status: "APPROVED" },
        data: { status: "ISSUED", issuedAt: now, issuedById: user.id, fromLocationId },
      });
      if (!count) throw new StockError("The request was already issued.");
      const van = r.toLocationId ?? (await vanFor(tx, r.staff.id))?.id ?? null;
      for (const l of r.lines) {
        const q = l.approvedQuantity ?? l.quantity;
        if (!q) continue;
        const transferId = randomUUID();
        const base = {
          itemId: l.itemId,
          reason: "ISSUE" as const,
          staffId: r.staff.id,
          supplyRequestId: r.id,
          transferId,
          unitCostCents: l.item.unitCostCents,
          note: `SR-${r.number}`,
          createdById: user.id,
        };
        await move(tx, { ...base, locationId: fromLocationId, quantity: -q });
        if (van && van !== fromLocationId)
          await move(tx, { ...base, locationId: van, quantity: q });
      }
    });
  } catch (err) {
    if (err instanceof StockError) return { ok: false, error: err.message };
    throw err;
  }
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "SupplyRequest",
    entityId: r.id,
    after: { status: "ISSUED", fromLocationId },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  await notifyUser(r.staff.userId, {
    title: `Supplies ready (SR-${r.number})`,
    body: r.lines
      .map((l) => `${l.approvedQuantity ?? l.quantity} × ${l.item.name}`)
      .join(", ")
      .slice(0, 200),
    href: "/staff/supplies",
  });
  return { ok: true, message: `SR-${r.number} issued to ${r.staff.firstName}` };
}
