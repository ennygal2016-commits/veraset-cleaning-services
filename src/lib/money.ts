/** Integer-cents helpers (CAD). Pure and dependency-free: safe in client components. */

/** amount × bps / 10 000, rounded half-up, using integer maths only (negative/zero → 0). */
export function pct(amountCents: number, bps: number): number {
  if (amountCents <= 0 || bps <= 0) return 0;
  return Math.floor((amountCents * bps + 5000) / 10000);
}

/** "$212" for whole dollars, "$21.50" otherwise; negatives as "−$21". */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? "−" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-CA");
  const rest = abs % 100;
  return `${sign}$${dollars}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}
