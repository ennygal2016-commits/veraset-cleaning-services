/**
 * Quote totals (pure, integer cents; safe in client components for the builder's live preview).
 * Subtotal = selected lines; discount (fixed or %) is capped at the subtotal; HST on what's left.
 */
import { pct } from "./money";

export type QuoteLineMath = {
  quantity: number;
  unitPriceCents: number;
  isOptional?: boolean;
  isSelected?: boolean;
};
export type QuoteDiscount = { discountCents?: number | null; discountBps?: number | null };

export const lineTotal = (l: Pick<QuoteLineMath, "quantity" | "unitPriceCents">) =>
  Math.max(0, Math.round(l.quantity)) * Math.round(l.unitPriceCents);

/** Optional lines count only when ticked; required lines always count. */
export const isCounted = (l: QuoteLineMath) => !l.isOptional || l.isSelected !== false;

export function quoteTotals(lines: QuoteLineMath[], discount: QuoteDiscount, taxRateBps: number) {
  const subtotalCents = lines.filter(isCounted).reduce((s, l) => s + lineTotal(l), 0);
  const raw = discount.discountBps
    ? pct(subtotalCents, discount.discountBps)
    : Math.max(0, discount.discountCents ?? 0);
  const discountCents = Math.min(raw, subtotalCents);
  const taxCents = pct(subtotalCents - discountCents, taxRateBps);
  return {
    subtotalCents,
    discountCents,
    taxCents,
    totalCents: subtotalCents - discountCents + taxCents,
  };
}

/** "Q-2026-0007" → next number in the year's sequence. */
export function nextQuoteNumber(year: number, lastNumber: string | null | undefined): string {
  const m = lastNumber?.match(/^Q-(\d{4})-(\d+)$/);
  const seq = m && Number(m[1]) === year ? Number(m[2]) + 1 : 1;
  return `Q-${year}-${String(seq).padStart(4, "0")}`;
}

/** "Q-2026-0007 v2" (v1 shows the bare number). */
export const quoteLabel = (q: { number: string; version: number }) =>
  q.version > 1 ? `${q.number} v${q.version}` : q.number;
