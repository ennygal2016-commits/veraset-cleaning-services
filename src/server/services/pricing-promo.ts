/** Promo-code validation and discount maths (pure). */
import type { PromoType } from "@prisma/client";

import { pct } from "@/lib/money";

export type PromoRecord = {
  id: string;
  code: string;
  type: PromoType;
  /** Cents for FIXED, basis points for PERCENT. */
  amount: number;
  active: boolean;
  deletedAt: Date | null;
  startsAt: Date | null;
  expiresAt: Date | null;
  maxRedemptions: number | null;
  redemptionCount: number;
  perClientLimit: number;
  firstCleanOnly: boolean;
  minSubtotalCents: number | null;
  /** Restricted to these services (empty / missing = all). */
  serviceIds?: string[];
};

export type PromoContext = {
  /** What the visitor typed (normalised upper case). */
  code: string;
  record: PromoRecord | null;
  /** Times this client already used the code (0 for a new client). */
  clientRedemptions: number;
  /** True when the client has no previous (non-cancelled) jobs. */
  isFirstClean: boolean;
  /** Services being bought (the booking's service, or the invoice's jobs). */
  serviceIds?: string[];
};

export type PromoRejection =
  | "not_found"
  | "inactive"
  | "not_started"
  | "expired"
  | "limit_reached"
  | "client_limit"
  | "first_clean_only"
  | "min_subtotal"
  | "service";

export type PromoResult = {
  code: string;
  promoId: string | null;
  applied: boolean;
  reason?: PromoRejection;
  discountCents: number;
};

export const PROMO_MESSAGES: Record<PromoRejection, string> = {
  not_found: "We don't recognise that code.",
  inactive: "That code is no longer active.",
  not_started: "That code isn't active yet.",
  expired: "That code has expired.",
  limit_reached: "That code has been fully redeemed.",
  client_limit: "You've already used that code.",
  first_clean_only: "That code is for first cleans only.",
  min_subtotal: "Your booking is below the minimum for that code.",
  service: "That code doesn't apply to this service.",
};

export function rejectPromo(
  ctx: PromoContext,
  subtotalCents: number,
  now: Date,
): PromoRejection | null {
  const p = ctx.record;
  if (!p) return "not_found";
  if (!p.active || p.deletedAt) return "inactive";
  if (p.startsAt && now < p.startsAt) return "not_started";
  if (p.expiresAt && now >= p.expiresAt) return "expired";
  if (p.maxRedemptions !== null && p.redemptionCount >= p.maxRedemptions) return "limit_reached";
  if (ctx.clientRedemptions >= p.perClientLimit) return "client_limit";
  if (p.firstCleanOnly && !ctx.isFirstClean) return "first_clean_only";
  if (p.serviceIds?.length && !(ctx.serviceIds ?? []).some((id) => p.serviceIds!.includes(id)))
    return "service";
  if (p.minSubtotalCents !== null && subtotalCents < p.minSubtotalCents) return "min_subtotal";
  return null;
}

/** Discount on `discountableCents` (after the frequency discount); never below zero. */
export function applyPromo(
  ctx: PromoContext,
  amounts: { subtotalCents: number; discountableCents: number; now: Date },
): PromoResult {
  const reason = rejectPromo(ctx, amounts.subtotalCents, amounts.now);
  const promoId = ctx.record?.id ?? null;
  if (reason) return { code: ctx.code, promoId, applied: false, reason, discountCents: 0 };
  const p = ctx.record!;
  const raw = p.type === "PERCENT" ? pct(amounts.discountableCents, p.amount) : p.amount;
  return {
    code: ctx.code,
    promoId,
    applied: true,
    discountCents: Math.min(raw, amounts.discountableCents),
  };
}
