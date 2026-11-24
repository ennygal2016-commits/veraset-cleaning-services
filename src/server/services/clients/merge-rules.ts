/**
 * Merge rules (pure): the survivor keeps its own values; empty fields are filled from the duplicate;
 * tags are unioned; credit balances add up; notes are concatenated with a marker.
 */
export type MergeFields = {
  displayName: string;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  billingLine1: string | null;
  billingLine2: string | null;
  billingCity: string | null;
  billingPostalCode: string | null;
  tags: string[];
  notes: string | null;
  creditBalanceCents: number;
  stripeCustomerId: string | null;
  number: number;
};

const FILL = [
  "companyName",
  "email",
  "phone",
  "billingLine1",
  "billingLine2",
  "billingCity",
  "billingPostalCode",
  "stripeCustomerId",
] as const;

export function mergeFields(survivor: MergeFields, duplicate: MergeFields) {
  const filled = Object.fromEntries(
    FILL.filter((k) => !survivor[k] && duplicate[k]).map((k) => [k, duplicate[k]]),
  ) as Partial<MergeFields>;
  const notes =
    [
      survivor.notes,
      duplicate.notes ? `[Merged from client #${duplicate.number}] ${duplicate.notes}` : null,
    ]
      .filter(Boolean)
      .join("\n\n") || null;
  return {
    ...filled,
    tags: [...new Set([...survivor.tags, ...duplicate.tags])],
    notes,
    creditBalanceCents: survivor.creditBalanceCents + duplicate.creditBalanceCents,
  };
}

/** Clients that can't be merged (with the reason), checked before any write. */
export function mergeBlocker(
  a: { id: string; deletedAt: Date | null; anonymisedAt: Date | null } | null,
  b: { id: string; deletedAt: Date | null; anonymisedAt: Date | null } | null,
): string | null {
  if (!a || !b || a.deletedAt || b.deletedAt) return "Both clients must exist and not be deleted.";
  if (a.id === b.id) return "Choose two different clients.";
  if (a.anonymisedAt || b.anonymisedAt) return "Anonymised clients can't be merged.";
  return null;
}
