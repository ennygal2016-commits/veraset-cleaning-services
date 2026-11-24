/**
 * Before/after diffs for audit entries (pure). Used to skip no-op saves and to render the audit
 * log viewer's change table: one row per changed leaf path ("ticketHours.URGENT").
 */
export type Change = { path: string; before: unknown; after: unknown };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Leaf-level changes between two JSON-ish values. Arrays compare as a whole. */
export function diffValues(before: unknown, after: unknown, prefix = ""): Change[] {
  if (isObject(before) && isObject(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap((k) => diffValues(before[k], after[k], prefix ? `${prefix}.${k}` : k));
  }
  if (isObject(before) && (after === undefined || after === null))
    return diffValues(before, {}, prefix);
  if (isObject(after) && (before === undefined || before === null))
    return diffValues({}, after, prefix);
  return JSON.stringify(before ?? null) === JSON.stringify(after ?? null)
    ? []
    : [{ path: prefix || "(value)", before: before ?? null, after: after ?? null }];
}

/** Display form of a diff value in the audit viewer and CSV. */
export function showValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v === "" ? '""' : v;
  return JSON.stringify(v);
}

/** Only the fields that changed, as compact before/after objects for logAudit. */
export function changedOnly<T extends Record<string, unknown>>(
  before: T,
  after: T,
): { before: Partial<T>; after: Partial<T> } | null {
  const keys = Object.keys(after).filter(
    (k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null),
  );
  if (!keys.length) return null;
  return {
    before: Object.fromEntries(keys.map((k) => [k, before[k] ?? null])) as Partial<T>,
    after: Object.fromEntries(keys.map((k) => [k, after[k] ?? null])) as Partial<T>,
  };
}
