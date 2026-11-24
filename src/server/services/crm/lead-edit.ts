/** Edit a lead's contact and property details from the drawer (audited, before/after). */
import "server-only";

import { z } from "zod";

import { normalizePostal } from "@/lib/postal";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import type { ActionResult } from "./lead-actions";

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

export const leadDetailsSchema = z.object({
  firstName: z.string().trim().min(1, "Enter a first name").max(80),
  lastName: opt(80),
  companyName: opt(120),
  email: z
    .union([z.literal(""), z.email("Enter a valid email")])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  phone: opt(30),
  addressLine1: opt(200),
  city: opt(80),
  postalCode: z
    .string()
    .trim()
    .max(10)
    .optional()
    .refine((v) => !v || normalizePostal(v) !== null, "Enter a valid postal code")
    .transform((v) => (v ? normalizePostal(v) : null)),
  propertyType: z
    .enum([
      "",
      "HOUSE",
      "TOWNHOUSE",
      "CONDO",
      "APARTMENT",
      "OFFICE",
      "RETAIL",
      "CLINIC",
      "COMMERCIAL",
      "OTHER",
    ])
    .optional()
    .transform((v) => v || null),
  sqft: z.coerce
    .number()
    .int()
    .min(0)
    .max(500_000)
    .optional()
    .transform((v) => v || null),
  bedrooms: z.coerce
    .number()
    .int()
    .min(0)
    .max(20)
    .optional()
    .transform((v) => (v === undefined ? null : v)),
  bathrooms: z.coerce
    .number()
    .int()
    .min(0)
    .max(20)
    .optional()
    .transform((v) => (v === undefined ? null : v)),
  estimatedValue: z.coerce
    .number()
    .min(0)
    .max(1_000_000)
    .optional()
    .transform((v) => (v === undefined ? null : Math.round(v * 100))),
});
export type LeadDetailsInput = z.input<typeof leadDetailsSchema>;

export async function updateLeadDetails(
  user: Pick<AuthUser, "id" | "permissions">,
  leadId: string,
  raw: LeadDetailsInput,
  ctx: { ip?: string | null; userAgent?: string | null } = {},
): Promise<ActionResult> {
  if (!can(user, "leads.edit") || !z.uuid().safeParse(leadId).success)
    return { ok: false, error: "You don't have permission to edit leads." };
  const parsed = leadDetailsSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the lead details.",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const lead = await db.lead.findFirst({ where: { id: leadId, deletedAt: null } });
  if (!lead) return { ok: false, error: "Lead not found." };
  const { estimatedValue, ...d } = parsed.data;
  const data = { ...d, estimatedValueCents: estimatedValue };
  const before = Object.fromEntries(
    Object.keys(data).map((k) => [k, (lead as Record<string, unknown>)[k]]),
  );
  await db.lead.update({ where: { id: lead.id }, data: data as never });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Lead",
    entityId: lead.id,
    before,
    after: data,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true };
}
