/**
 * Inventory rules (pure; safe in client components): stock never goes below zero, low stock and
 * reorder suggestions, purchase-order totals and receiving status, keys out too long, and the
 * estimated supply cost of a visit (estimates are thousandths of a unit, costs integer cents).
 */

export const MOVEMENT_LABEL: Record<string, string> = {
  PURCHASE: "Received",
  ISSUE: "Issued",
  RETURN: "Returned",
  JOB_USAGE: "Used on a visit",
  TRANSFER: "Transfer",
  ADJUSTMENT: "Adjustment",
  WRITE_OFF: "Write-off",
};

/** New quantity after a movement, or an error when it would go negative. */
export function applyMovement(
  onHand: number,
  delta: number,
): { ok: true; quantity: number } | { ok: false; error: string } {
  if (!Number.isInteger(delta) || delta === 0)
    return { ok: false, error: "Enter a whole quantity other than 0." };
  const quantity = onHand + delta;
  if (quantity < 0) return { ok: false, error: `Only ${onHand} on hand there.` };
  return { ok: true, quantity };
}

export const isLow = (onHand: number, reorderPoint: number) =>
  reorderPoint > 0 && onHand <= reorderPoint;

/** How many to order: the reorder quantity, or enough to get back above the reorder point. */
export function reorderSuggestion(onHand: number, reorderPoint: number, reorderQty: number) {
  if (!isLow(onHand, reorderPoint)) return 0;
  return Math.max(reorderQty, reorderPoint - onHand + 1);
}

export type PoLine = { quantity: number; receivedQuantity: number; unitCostCents: number };
export const poTotal = (lines: Pick<PoLine, "quantity" | "unitCostCents">[]) =>
  lines.reduce((s, l) => s + l.quantity * l.unitCostCents, 0);

/** Status after receiving: every line complete → RECEIVED, some received → PARTIALLY_RECEIVED. */
export function poStatusAfterReceive(
  lines: Pick<PoLine, "quantity" | "receivedQuantity">[],
): "RECEIVED" | "PARTIALLY_RECEIVED" | "SENT" {
  if (lines.length && lines.every((l) => l.receivedQuantity >= l.quantity)) return "RECEIVED";
  return lines.some((l) => l.receivedQuantity > 0) ? "PARTIALLY_RECEIVED" : "SENT";
}

export const KEY_OVERDUE_HOURS = 24;
/** A key signed out longer than the limit (null checkedOutAt = in the office). */
export function keyOverdue(checkedOutAt: Date | null, now: Date, hours = KEY_OVERDUE_HOURS) {
  return Boolean(checkedOutAt) && now.getTime() - checkedOutAt!.getTime() > hours * 3_600_000;
}

/** "26 h", "3 d 4 h": how long a key has been out. */
export function heldFor(checkedOutAt: Date, now: Date) {
  const h = Math.max(0, Math.floor((now.getTime() - checkedOutAt.getTime()) / 3_600_000));
  return h >= 48 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h`;
}

/** Estimated supply cost of one visit: Σ milliUnits × unit cost ÷ 1000, rounded half-up per line. */
export function estimateCostCents(lines: { milliUnits: number; unitCostCents: number }[]) {
  return lines.reduce(
    (s, l) => s + Math.floor((Math.max(0, l.milliUnits) * l.unitCostCents + 500) / 1000),
    0,
  );
}

/** "0.25" ⇄ 250 milli-units (UI input). */
export const toMilli = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : NaN;
};
export const fromMilli = (m: number) => String(m / 1000);

export const poNumber = (n: number) => `PO-${String(n).padStart(4, "0")}`;
export const keyTag = (n: number) => `K-${String(n).padStart(4, "0")}`;
