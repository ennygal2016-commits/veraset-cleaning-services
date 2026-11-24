/**
 * Settings store: every editable Setting row is validated by its schema (src/lib/settings/schemas.ts),
 * saved with an audit entry holding only the changed fields (before/after) and takes effect at
 * once — readers query the table per request, and cached public content is revalidated here.
 */
import "server-only";

import type { Prisma } from "@prisma/client";

import { diffValues } from "@/lib/settings/diff";
import {
  SETTING_LABELS,
  SETTING_SCHEMAS,
  type SettingKey,
  type SettingValue,
} from "@/lib/settings/schemas";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";

type Actor = { id: string };
export type SaveResult =
  { ok: true; changed: number } | { ok: false; error: string; field?: string };

const DEFAULTS: Partial<Record<SettingKey, unknown>> = {
  "company.hours": {
    mon: [480, 1140],
    tue: [480, 1140],
    wed: [480, 1140],
    thu: [480, 1140],
    fri: [480, 1140],
    sat: [480, 1140],
    sun: null,
  },
  tax: { name: "HST", rateBps: 1300, province: "ON" },
  "policy.cancellation": { windowHours: 48, feeBps: 5000, minFeeCents: 5000 },
  "policy.deposit": { mode: "card_on_file", depositBps: 0, preauthCents: 0 },
  "policy.reclean": { claimWindowHours: 24, billable: false },
  "policy.lockout": { feeCents: 7500 },
  booking: {
    arrivalWindowMinutes: 120,
    windowStepMinutes: 60,
    leadTimeHours: 24,
    generateWeeksAhead: 8,
    lateCheckInMinutes: 15,
    travelBufferMinutes: 30,
    maxDailyHours: 8,
  },
  "staff.geofence": { radiusMeters: 150 },
  "notifications.quietHours": { start: "21:00", end: "08:00" },
  retention: {
    jobPhotosMonths: 12,
    messageLogMonths: 24,
    webhookPayloadDays: 90,
    abandonedLeadMonths: 12,
    chatTranscriptMonths: 24,
    auditLogYears: 7,
  },
};

/** Parsed value (schema defaults filled in). Falls back to the default when the stored row is invalid. */
export async function readSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const row = await db.setting.findUnique({ where: { key } });
  const schema = SETTING_SCHEMAS[key];
  const parsed = schema.safeParse(row?.value ?? DEFAULTS[key] ?? {});
  if (parsed.success) return parsed.data as SettingValue<K>;
  const fallback = schema.safeParse(DEFAULTS[key] ?? {});
  return (fallback.success ? fallback.data : (row?.value ?? {})) as SettingValue<K>;
}

export async function readSettings<K extends SettingKey>(
  keys: K[],
): Promise<{ [P in K]: SettingValue<P> }> {
  const entries = await Promise.all(keys.map(async (k) => [k, await readSetting(k)] as const));
  return Object.fromEntries(entries) as { [P in K]: SettingValue<P> };
}

/** Public pages that show a given setting (marketing NAP, booking wizard rules). */
const PUBLIC_EFFECT: Partial<
  Record<SettingKey, { tags: (typeof TAGS)[keyof typeof TAGS][]; paths?: string[] }>
> = {
  "company.profile": { tags: [TAGS.settings, TAGS.all] },
  "company.hours": { tags: [TAGS.settings], paths: ["/contact"] },
  tax: { tags: [TAGS.pricing, TAGS.settings] },
  "policy.cancellation": { tags: [TAGS.settings, TAGS.faqs] },
  "policy.deposit": { tags: [TAGS.settings] },
  "policy.reclean": { tags: [TAGS.settings] },
  booking: { tags: [TAGS.settings] },
  "notifications.officeEmail": { tags: [TAGS.settings] },
};

export async function saveSetting<K extends SettingKey>(
  actor: Actor,
  key: K,
  raw: unknown,
  opts: { reason?: string } = {},
): Promise<SaveResult> {
  const schema = SETTING_SCHEMAS[key];
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      error: issue
        ? `${issue.path.join(".") || SETTING_LABELS[key]}: ${issue.message}`
        : "Invalid value",
      field: issue?.path.join("."),
    };
  }
  const row = await db.setting.findUnique({ where: { key } });
  const before = (row?.value ?? null) as Record<string, unknown> | null;
  let value = { ...(before ?? {}), ...(parsed.data as Record<string, unknown>) };
  if (key === "company.profile") {
    // Invoices and PDFs read a single address line.
    const v = value as { street?: string; city?: string; province?: string; postalCode?: string };
    value = {
      ...value,
      addressLine: [
        v.street,
        v.city && `${v.city}, ${v.province ?? "ON"} ${v.postalCode ?? ""}`.trim(),
      ]
        .filter(Boolean)
        .join(", "),
    };
  }
  const changes = diffValues(before ?? {}, value);
  if (!changes.length) return { ok: true, changed: 0 };

  await db.setting.upsert({
    where: { key },
    create: {
      key,
      value: value as Prisma.InputJsonValue,
      description: SETTING_LABELS[key],
      updatedById: actor.id,
    },
    update: { value: value as Prisma.InputJsonValue, updatedById: actor.id },
  });
  await logAudit({
    actor,
    action: row ? "UPDATE" : "CREATE",
    entity: "Setting",
    entityId: key,
    before: Object.fromEntries(changes.map((c) => [c.path, c.before])),
    after: Object.fromEntries(changes.map((c) => [c.path, c.after])),
    reason: opts.reason,
  });
  const effect = PUBLIC_EFFECT[key];
  if (effect) await revalidatePublic(effect.tags, effect.paths);
  return { ok: true, changed: changes.length };
}
