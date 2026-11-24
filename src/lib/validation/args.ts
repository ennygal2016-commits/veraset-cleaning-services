/**
 * Zod helpers for server-action arguments (Phase 21: every action validates its input with zod).
 * Server actions receive whatever the client sends, regardless of the TypeScript signature, so
 * ids, enums, numbers and strings are parsed here before reaching a service.
 */
import { z } from "zod";

export const idSchema = z.uuid();
const optionalText = (max: number) => z.string().max(max).optional();

/** A UUID or "" (services treat "" as not found). */
export const uuidArg = (v: unknown): string => {
  const r = idSchema.safeParse(v);
  return r.success ? r.data : "";
};
export const uuidList = (v: unknown, max = 500): string[] => {
  const r = z.array(z.unknown()).max(max).safeParse(v);
  return r.success ? r.data.map(uuidArg).filter(Boolean) : [];
};
/** One of the allowed values, else null. */
export const enumArg = <T extends string>(v: unknown, values: readonly T[]): T | null => {
  const r = z.enum(values as [T, ...T[]]).safeParse(v);
  return r.success ? r.data : null;
};
/** Trimmed text capped at `max` ("" when missing or not a string). */
export const textArg = (v: unknown, max: number): string => {
  const r = z.string().safeParse(v);
  return r.success ? r.data.trim().slice(0, max) : "";
};
export const optionalTextArg = (v: unknown, max: number): string | undefined => {
  const r = optionalText(100_000).safeParse(v);
  return r.success && r.data !== undefined ? r.data.trim().slice(0, max) : undefined;
};
/** Finite integer within bounds, else null. */
export const intArg = (
  v: unknown,
  min = Number.MIN_SAFE_INTEGER,
  max = Number.MAX_SAFE_INTEGER,
): number | null => {
  const r = z.coerce.number().int().min(min).max(max).safeParse(v);
  return r.success ? r.data : null;
};
export const boolArg = (v: unknown): boolean => z.boolean().safeParse(v).success && v === true;
/** "YYYY-MM-DD" (a calendar day), else null. */
export const ymdArg = (v: unknown): string | null => {
  const r = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .safeParse(v);
  return r.success ? r.data : null;
};
/** An ISO instant, else null. */
export const instantArg = (v: unknown): Date | null => {
  const r = z.iso.datetime({ offset: true }).or(z.iso.datetime()).safeParse(v);
  return r.success ? new Date(r.data) : null;
};
/** Provider ids such as Stripe "pm_…" / "pi_…" (prefix + url-safe characters). */
export const providerIdArg = (v: unknown, prefix: string): string => {
  const r = z
    .string()
    .regex(new RegExp(`^${prefix}_[A-Za-z0-9_]{6,120}$`))
    .safeParse(v);
  return r.success ? r.data : "";
};
