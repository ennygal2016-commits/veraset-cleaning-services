/**
 * Invoice maths (pure, integer cents; safe in client components).
 *
 * Totals: subtotal = Σ lines; the discount is capped at the subtotal and shared between taxable and
 * exempt lines in proportion; HST is charged on the discounted taxable amount (half-up, see pct()).
 * Balance = total − net cash paid (payments − refunds) − applied credit notes.
 */
import { pct } from "@/lib/money";

export type InvoiceStatusValue =
  "DRAFT" | "SENT" | "PARTIAL" | "PAID" | "OVERDUE" | "VOID" | "REFUNDED";

export type LineMath = { quantity: number; unitPriceCents: number; taxable?: boolean };

export const lineTotal = (l: Pick<LineMath, "quantity" | "unitPriceCents">) =>
  Math.round(l.quantity) * Math.round(l.unitPriceCents);

export function invoiceTotals(lines: LineMath[], discountCents: number, taxRateBps: number) {
  const subtotalCents = lines.reduce((s, l) => s + lineTotal(l), 0);
  const taxableBase = lines
    .filter((l) => l.taxable !== false)
    .reduce((s, l) => s + lineTotal(l), 0);
  const discount = Math.max(0, Math.min(Math.round(discountCents), Math.max(0, subtotalCents)));
  // Share of the discount that lands on taxable lines (integer, half-up).
  const taxableDiscount =
    subtotalCents > 0
      ? Math.min(
          taxableBase,
          Math.floor((discount * taxableBase * 2 + subtotalCents) / (2 * subtotalCents)),
        )
      : 0;
  const taxCents = pct(Math.max(0, taxableBase - taxableDiscount), taxRateBps);
  return {
    subtotalCents,
    discountCents: discount,
    taxCents,
    totalCents: subtotalCents - discount + taxCents,
  };
}

export type Settlement = {
  totalCents: number;
  /** Σ succeeded payments (before refunds) */
  grossPaidCents: number;
  /** Σ succeeded refunds */
  refundedCents: number;
  /** Σ applied credit notes (amount + tax) */
  creditedCents: number;
};

export const netPaid = (s: Pick<Settlement, "grossPaidCents" | "refundedCents">) =>
  s.grossPaidCents - s.refundedCents;

export const balanceOf = (i: {
  totalCents: number;
  amountPaidCents: number;
  creditedCents?: number;
}) => Math.max(0, i.totalCents - i.amountPaidCents - (i.creditedCents ?? 0));

/** Status from the money, the due date and the current status (VOID and DRAFT are sticky). */
export function invoiceStatus(
  current: InvoiceStatusValue,
  s: Settlement,
  dueYmd: string,
  todayYmd: string,
): InvoiceStatusValue {
  if (current === "VOID" || current === "DRAFT") return current;
  const net = netPaid(s);
  if (s.refundedCents > 0 && net <= 0 && s.creditedCents >= s.totalCents) return "REFUNDED";
  if (s.totalCents > 0 && net + s.creditedCents >= s.totalCents) return "PAID";
  if (net + s.creditedCents > 0) return "PARTIAL";
  return dueYmd < todayYmd ? "OVERDUE" : "SENT";
}

export const OPEN_STATUSES = ["SENT", "PARTIAL", "OVERDUE"] as const;
export const isOpen = (status: string) => (OPEN_STATUSES as readonly string[]).includes(status);

/** INV-0001 … INV-9999, INV-10000 (sequence value → number). */
export const invoiceNumber = (n: number) => `INV-${String(n).padStart(4, "0")}`;
export const creditNoteNumber = (n: number) => `CN-${String(n).padStart(4, "0")}`;

/** Splits a tax-inclusive amount (e.g. a refund) into pre-tax + HST, so the credit note matches the cash. */
export function splitInclusive(grossCents: number, taxRateBps: number) {
  const pre = Math.floor(
    (grossCents * 10_000 * 2 + (10_000 + taxRateBps)) / (2 * (10_000 + taxRateBps)),
  );
  return { amountCents: pre, taxCents: grossCents - pre };
}

/** How much of `balance` a stored value (account credit, gift card) can cover. */
export const coverable = (balanceCents: number, availableCents: number) =>
  Math.max(0, Math.min(balanceCents, availableCents));

export { addDaysUtc, daysBetween, dbDay, monthOf, previousMonth, ymdOf } from "./dates";
