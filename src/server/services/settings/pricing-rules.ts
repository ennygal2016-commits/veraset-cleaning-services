/**
 * Pricing rules in Settings: list, change (= new version with an effective date), schedule/cancel
 * future changes, add rules, switch rules on/off, and the price simulator (runs the real quote()).
 * quote() loads rules per call, so a saved change prices the very next quote — no cache, no redeploy.
 */
import "server-only";

import type { AmountType, Prisma, PricingRuleType } from "@prisma/client";
import { fromZonedTime } from "date-fns-tz";
import { z } from "zod";

import {
  AMOUNT_TYPES_FOR,
  canCancelVersion,
  formatAmount,
  parseAmount,
  planVersion,
  reopenAfterCancel,
} from "@/lib/settings/pricing-rules";
import type { QuoteInput } from "@/lib/validation/booking";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";
import { revalidatePublic, TAGS } from "@/server/services/content/cache";
import { BookingError, quote } from "@/server/services/pricing";
import { QuoteError } from "@/server/services/pricing-engine";

type Actor = { id: string };
type Result = { ok: true; id?: string } | { ok: false; error: string };
const TZ = "America/Toronto";
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export async function listRules() {
  return db.pricingRule.findMany({
    where: { deletedAt: null },
    include: {
      service: { select: { id: true, name: true, slug: true } },
      versions: { orderBy: { version: "desc" } },
    },
    orderBy: [{ type: "asc" }, { key: "asc" }],
  });
}
export type RuleRow = Awaited<ReturnType<typeof listRules>>[number];

export const getRule = (id: string) =>
  db.pricingRule.findFirst({
    where: { id, deletedAt: null },
    include: {
      service: { select: { id: true, name: true } },
      versions: { orderBy: { version: "desc" } },
    },
  });

const changeSchema = z.object({
  amount: z.string().max(20),
  effective: z.union([ymd, z.literal("")]).default(""),
  note: z.string().trim().max(200).default(""),
});

const snapshot = (v: {
  version: number;
  amount: number;
  amountType: AmountType;
  validFrom: Date;
}) => ({
  version: v.version,
  amount: v.amount,
  display: formatAmount(v.amountType, v.amount),
  validFrom: v.validFrom.toISOString(),
});

/** New version n+1. "effective" blank = now; a date = midnight Toronto that day. */
export async function changeRule(
  actor: Actor,
  ruleId: string,
  raw: unknown,
  now = new Date(),
): Promise<Result> {
  const p = changeSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "Enter an amount and an optional effective date." };
  return db
    .$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PricingRule" WHERE id = ${ruleId}::uuid FOR UPDATE`;
      const rule = await tx.pricingRule.findFirst({
        where: { id: ruleId, deletedAt: null },
        include: { versions: true },
      });
      if (!rule) return { ok: false as const, error: "Rule not found." };
      const latest = [...rule.versions].sort((a, b) => b.version - a.version)[0];
      const amountType = latest?.amountType ?? AMOUNT_TYPES_FOR[rule.type][0]!;
      const amount = parseAmount(amountType, p.data.amount);
      if (amount === null)
        return {
          ok: false as const,
          error:
            amountType === "PERCENT_BPS"
              ? "Enter a percentage between 0 and 100."
              : amountType === "MINUTES"
                ? "Enter whole minutes."
                : "Enter a dollar amount.",
        };
      const validFrom = p.data.effective ? fromZonedTime(`${p.data.effective}T00:00:00`, TZ) : null;
      const plan = planVersion(rule.versions, { amount, amountType, validFrom }, now);
      if (!plan.ok) return plan;
      for (const c of plan.close)
        await tx.pricingRuleVersion.update({ where: { id: c.id }, data: { validTo: c.validTo } });
      const inForce = rule.versions.find((v) => plan.close.some((c) => c.id === v.id)) ?? latest;
      const created = await tx.pricingRuleVersion.create({
        data: {
          ruleId,
          version: plan.version,
          amountType,
          amount,
          conditions: (latest?.conditions ?? {}) as Prisma.InputJsonValue,
          validFrom: plan.validFrom,
          note: p.data.note || null,
          createdById: actor.id,
        },
      });
      await logAudit(
        {
          actor,
          action: "UPDATE",
          entity: "PricingRule",
          entityId: ruleId,
          before: inForce ? { rule: rule.key, ...snapshot(inForce) } : { rule: rule.key },
          after: { rule: rule.key, ...snapshot(created) },
          reason: p.data.note || undefined,
        },
        tx,
      );
      return { ok: true as const, id: created.id };
    })
    .then(async (r) => {
      if (r.ok) await revalidatePublic([TAGS.pricing]);
      return r;
    });
}

/** Cancel a change that hasn't taken effect; the version it replaced is re-opened. */
export async function cancelVersion(
  actor: Actor,
  versionId: string,
  now = new Date(),
): Promise<Result> {
  const v = await db.pricingRuleVersion.findUnique({
    where: { id: versionId },
    include: { rule: { include: { versions: true } } },
  });
  if (!v) return { ok: false, error: "Version not found." };
  if (!canCancelVersion(v, v.rule.versions, now))
    return { ok: false, error: "Only a scheduled change that hasn't started can be cancelled." };
  const reopen = reopenAfterCancel(v.rule.versions, v);
  await db.$transaction([
    db.pricingRuleVersion.delete({ where: { id: v.id } }),
    ...(reopen
      ? [db.pricingRuleVersion.update({ where: { id: reopen }, data: { validTo: null } })]
      : []),
  ]);
  await logAudit({
    actor,
    action: "DELETE",
    entity: "PricingRule",
    entityId: v.ruleId,
    before: { rule: v.rule.key, ...snapshot(v) },
    reason: "Scheduled change cancelled",
  });
  await revalidatePublic([TAGS.pricing]);
  return { ok: true };
}

export async function setRuleActive(
  actor: Actor,
  ruleId: string,
  active: boolean,
): Promise<Result> {
  const r = await db.pricingRule.findFirst({ where: { id: ruleId, deletedAt: null } });
  if (!r) return { ok: false, error: "Rule not found." };
  if (r.active === active) return { ok: true };
  await db.pricingRule.update({ where: { id: ruleId }, data: { active } });
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "PricingRule",
    entityId: ruleId,
    before: { rule: r.key, active: r.active },
    after: { rule: r.key, active },
  });
  await revalidatePublic([TAGS.pricing]);
  return { ok: true };
}

const CONDITION_KEYS = ["sizeBand", "frequency", "dirtiness", "per"] as const;
const newRuleSchema = z.object({
  name: z.string().trim().min(3).max(80),
  type: z.string(),
  serviceId: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  amountType: z.enum(["FIXED_CENTS", "PERCENT_BPS", "MINUTES"]),
  amount: z.string().max(20),
  condKey: z.union([z.enum(CONDITION_KEYS), z.literal("")]).default(""),
  condValue: z.string().trim().max(40).default(""),
  priority: z.coerce.number().int().min(0).max(1000).default(100),
  effective: z.union([ymd, z.literal("")]).default(""),
});

/** A new rule (e.g. a holiday-season surcharge for one service) with version 1. */
export async function createRule(actor: Actor, raw: unknown, now = new Date()): Promise<Result> {
  const p = newRuleSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid rule" };
  const type = p.data.type as PricingRuleType;
  if (!(type in AMOUNT_TYPES_FOR)) return { ok: false, error: "Pick a rule type." };
  if (!AMOUNT_TYPES_FOR[type].includes(p.data.amountType))
    return { ok: false, error: "That amount type doesn't apply to this rule type." };
  const amount = parseAmount(p.data.amountType, p.data.amount);
  if (amount === null) return { ok: false, error: "Enter a valid amount." };
  const conditions: Record<string, unknown> = {};
  if (p.data.condKey && p.data.condValue)
    conditions[p.data.condKey] =
      p.data.condKey === "dirtiness"
        ? Number(p.data.condValue)
        : p.data.condValue.toUpperCase().replace(/[^A-Z0-9_]/g, "");
  if (p.data.condKey === "per") conditions.per = p.data.condValue.toLowerCase();
  const key = `custom.${p.data.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40)}.${Date.now().toString(36)}`;
  const validFrom = p.data.effective ? fromZonedTime(`${p.data.effective}T00:00:00`, TZ) : now;
  const rule = await db.pricingRule.create({
    data: {
      key,
      name: p.data.name,
      type,
      serviceId: p.data.serviceId,
      priority: p.data.priority,
      createdById: actor.id,
      versions: {
        create: {
          version: 1,
          amountType: p.data.amountType,
          amount,
          conditions: conditions as Prisma.InputJsonValue,
          validFrom: validFrom < now ? now : validFrom,
          createdById: actor.id,
        },
      },
    },
  });
  await logAudit({
    actor,
    action: "CREATE",
    entity: "PricingRule",
    entityId: rule.id,
    after: {
      rule: key,
      name: p.data.name,
      type,
      serviceId: p.data.serviceId,
      conditions,
      amount: formatAmount(p.data.amountType, amount),
    },
  });
  await revalidatePublic([TAGS.pricing]);
  return { ok: true, id: rule.id };
}

/** Price simulator: the booking engine with any inputs, priced as of `at` (default now). */
export async function simulate(input: QuoteInput, at?: Date) {
  try {
    const r = await quote(input, { now: at ?? new Date() });
    return {
      ok: true as const,
      quote: r.quote,
      service: r.service.name,
      zone: r.zone?.name ?? null,
    };
  } catch (err) {
    if (err instanceof BookingError || err instanceof QuoteError)
      return { ok: false as const, error: err.message };
    throw err;
  }
}
