/**
 * Support settings: SLA policy (Setting "support.sla": hours by priority, per-type overrides, "SLA
 * risk" window) and canned replies (MessageTemplate key "support.reply.<slug>", channel EMAIL).
 */
import "server-only";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import {
  parseSlaPolicy,
  slaHours,
  TICKET_PRIORITIES,
  TICKET_TYPES,
  type PriorityValue,
  type SlaPolicy,
} from "@/lib/support";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Tx = Pick<typeof db, "setting">;
type Result = { ok: true; message?: string } | { ok: false; error: string };

export async function getSlaPolicy(tx: Tx = db): Promise<SlaPolicy> {
  return parseSlaPolicy((await tx.setting.findUnique({ where: { key: "support.sla" } }))?.value);
}

export async function slaDueFor(type: string, priority: PriorityValue, from: Date, tx: Tx = db) {
  return new Date(from.getTime() + slaHours(await getSlaPolicy(tx), type, priority) * 3_600_000);
}

const hoursField = z.coerce.number().positive("Hours must be above 0").max(720, "At most 30 days");
const slaSchema = z.object({
  ticketHours: z.object(
    Object.fromEntries(TICKET_PRIORITIES.map((p) => [p, hoursField])) as Record<
      PriorityValue,
      typeof hoursField
    >,
  ),
  typeHours: z
    .partialRecord(
      z.enum(TICKET_TYPES),
      z.partialRecord(z.enum(TICKET_PRIORITIES), hoursField.optional()),
    )
    .default({}),
  atRiskMinutes: z.coerce
    .number()
    .int()
    .min(15)
    .max(24 * 60),
});

/** Saves the SLA policy; keeps the lead-response setting in the same row untouched. */
export async function saveSlaPolicy(user: Actor, raw: unknown): Promise<Result> {
  if (!can(user, "settings.manage"))
    return { ok: false, error: "Only owners can change SLA policies." };
  const parsed = slaSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the hours." };
  const row = await db.setting.findUnique({ where: { key: "support.sla" } });
  const before = (row?.value ?? {}) as Record<string, unknown>;
  const typeHours = Object.fromEntries(
    Object.entries(parsed.data.typeHours)
      .map(([t, v]) => [t, Object.fromEntries(Object.entries(v).filter(([, h]) => h))])
      .filter(([, v]) => Object.keys(v as object).length),
  );
  const value = {
    ...before,
    ticketHours: parsed.data.ticketHours,
    typeHours,
    atRiskMinutes: parsed.data.atRiskMinutes,
  } as Prisma.InputJsonValue;
  await db.setting.upsert({
    where: { key: "support.sla" },
    create: { key: "support.sla", value, description: "SLA targets", updatedById: user.id },
    update: { value, updatedById: user.id },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Setting",
    entityId: null,
    before: { key: "support.sla", ...before },
    after: { key: "support.sla", ...(value as object) },
  });
  return { ok: true, message: "SLA policy saved. New and re-prioritised tickets use it." };
}

// ── Canned replies ──────────────────────────────────────────────────────────────────────────────
export const CANNED_PREFIX = "support.reply.";
export type CannedReply = { id: string; title: string; body: string };

export async function listCannedReplies(): Promise<CannedReply[]> {
  const rows = await db.messageTemplate.findMany({
    where: { key: { startsWith: CANNED_PREFIX }, channel: "EMAIL", enabled: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, body: true },
  });
  return rows.map((r) => ({ id: r.id, title: r.name, body: r.body }));
}

const cannedSchema = z.object({
  id: z.uuid().optional(),
  title: z.string().trim().min(2, "Give it a title").max(80),
  body: z.string().trim().min(2, "Write the reply").max(2000),
});

export async function saveCannedReply(user: Actor, raw: unknown): Promise<Result> {
  if (!can(user, "support.edit"))
    return { ok: false, error: "You don't have permission to edit canned replies." };
  const p = cannedSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the reply." };
  const slug =
    p.data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 60) || "reply";
  if (p.data.id) {
    const { count } = await db.messageTemplate.updateMany({
      where: { id: p.data.id, key: { startsWith: CANNED_PREFIX } },
      data: { name: p.data.title, body: p.data.body },
    });
    if (!count) return { ok: false, error: "Reply not found." };
  } else {
    const key = `${CANNED_PREFIX}${slug}`;
    if (await db.messageTemplate.findFirst({ where: { key, channel: "EMAIL" } }))
      return { ok: false, error: "A reply with that title already exists." };
    await db.messageTemplate.create({
      data: { key, channel: "EMAIL", name: p.data.title, body: p.data.body, createdById: user.id },
    });
  }
  await logAudit({
    actor: { id: user.id },
    action: p.data.id ? "UPDATE" : "CREATE",
    entity: "MessageTemplate",
    entityId: p.data.id ?? null,
    after: { canned: p.data.title },
  });
  return { ok: true, message: "Canned reply saved." };
}

export async function deleteCannedReply(user: Actor, id: string): Promise<Result> {
  if (!can(user, "support.edit") || !z.uuid().safeParse(id).success)
    return { ok: false, error: "Reply not found." };
  const { count } = await db.messageTemplate.deleteMany({
    where: { id, key: { startsWith: CANNED_PREFIX } },
  });
  if (count)
    await logAudit({
      actor: { id: user.id },
      action: "DELETE",
      entity: "MessageTemplate",
      entityId: id,
    });
  return count
    ? { ok: true, message: "Canned reply deleted." }
    : { ok: false, error: "Reply not found." };
}
