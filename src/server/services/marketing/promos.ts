/**
 * Promo codes (admin). Rules are enforced by pricing-promo.ts at quote/booking time and on invoices:
 * % or fixed, first clean only, total + per-client usage limits, start/expiry, minimum spend and
 * specific services. Codes are upper-case; a used code can be deactivated but not renamed.
 */
import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";

type Actor = { id: string };

export const promoSchema = z
  .object({
    id: z.uuid().optional(),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{3,30}$/, "3–30 letters, numbers or hyphens"),
    description: z.string().trim().max(200).optional().default(""),
    type: z.enum(["PERCENT", "FIXED"]),
    /** PERCENT: whole percent (1–100). FIXED: dollars. Converted to bps / cents. */
    value: z.number().positive("Enter the discount"),
    maxRedemptions: z.number().int().positive().nullable().optional(),
    perClientLimit: z.number().int().min(1).max(100).default(1),
    firstCleanOnly: z.boolean().default(false),
    minSubtotal: z.number().min(0).nullable().optional(),
    serviceIds: z.array(z.uuid()).max(50).default([]),
    startsAt: z.string().optional().default(""),
    expiresAt: z.string().optional().default(""),
    active: z.boolean().default(true),
  })
  .superRefine((d, ctx) => {
    if (d.type === "PERCENT" && (d.value > 100 || !Number.isInteger(d.value)))
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "Use a whole percent from 1 to 100",
      });
    if (d.type === "FIXED" && d.value > 5000)
      ctx.addIssue({ code: "custom", path: ["value"], message: "That's more than $5,000" });
    if (d.startsAt && d.expiresAt && new Date(d.expiresAt) <= new Date(d.startsAt))
      ctx.addIssue({
        code: "custom",
        path: ["expiresAt"],
        message: "Expiry must be after the start",
      });
  });
export type PromoInput = z.input<typeof promoSchema>;

export async function savePromo(actor: Actor, raw: PromoInput) {
  const p = promoSchema.safeParse(raw);
  if (!p.success)
    return {
      ok: false as const,
      error: p.error.issues[0]!.message,
      field: String(p.error.issues[0]!.path[0]),
    };
  const d = p.data;
  const current = d.id ? await db.promo.findFirst({ where: { id: d.id, deletedAt: null } }) : null;
  if (d.id && !current) return { ok: false as const, error: "Promo not found." };
  if (current && current.code !== d.code && current.redemptionCount > 0)
    return {
      ok: false as const,
      error: "This code has been used — deactivate it and create a new one.",
      field: "code",
    };
  if (
    d.serviceIds.length &&
    (await db.service.count({ where: { id: { in: d.serviceIds } } })) !== d.serviceIds.length
  )
    return { ok: false as const, error: "Choose services from the list.", field: "serviceIds" };
  const data = {
    code: d.code,
    description: d.description || null,
    type: d.type,
    amount: d.type === "PERCENT" ? Math.round(d.value * 100) : Math.round(d.value * 100),
    maxRedemptions: d.maxRedemptions ?? null,
    perClientLimit: d.perClientLimit,
    firstCleanOnly: d.firstCleanOnly,
    minSubtotalCents: d.minSubtotal != null ? Math.round(d.minSubtotal * 100) : null,
    serviceIds: d.serviceIds,
    startsAt: d.startsAt ? new Date(d.startsAt) : null,
    expiresAt: d.expiresAt ? new Date(d.expiresAt) : null,
    active: d.active,
  };
  try {
    const row = current
      ? await db.promo.update({ where: { id: current.id }, data })
      : await db.promo.create({ data: { ...data, createdById: actor.id } });
    await logAudit({
      actor,
      action: current ? "UPDATE" : "CREATE",
      entity: "Promo",
      entityId: row.id,
      before: current
        ? { code: current.code, amount: current.amount, active: current.active }
        : undefined,
      after: data,
    });
    await revalidatePublic([TAGS.pricing]);
    return { ok: true as const, id: row.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
      return { ok: false as const, error: "That code already exists.", field: "code" };
    throw err;
  }
}

export async function deletePromo(actor: Actor, id: string) {
  await db.promo.update({ where: { id }, data: { deletedAt: new Date(), active: false } });
  await logAudit({ actor, action: "DELETE", entity: "Promo", entityId: id });
  return { ok: true as const };
}

export async function listPromos() {
  const [rows, services] = await Promise.all([
    db.promo.findMany({
      where: { deletedAt: null },
      orderBy: [{ active: "desc" }, { createdAt: "desc" }],
      include: { _count: { select: { jobs: true } } },
    }),
    db.service.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
  ]);
  return { rows, services };
}

/** "20% off", "$25 off" for lists. */
export const promoValueLabel = (p: { type: string; amount: number }) =>
  p.type === "PERCENT"
    ? `${p.amount / 100}% off`
    : `$${(p.amount / 100).toFixed(p.amount % 100 ? 2 : 0)} off`;
