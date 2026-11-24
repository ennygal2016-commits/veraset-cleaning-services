"use server";

/**
 * Settings actions. Reading settings needs settings.view; every change needs settings.manage and is
 * audited by the service with before/after values. Nothing here needs a redeploy: readers query
 * the DB per request and cached public pages are revalidated by the services.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { isSettingKey } from "@/lib/settings/schemas";
import type { QuoteInput } from "@/lib/validation/booking";
import { requirePermission } from "@/server/auth/current-user";
import { deleteAddOn, saveAddOn, updateService } from "@/server/services/settings/catalog";
import { addHoliday, deleteHoliday, updateHoliday } from "@/server/services/settings/company";
import { testIntegration, type IntegrationKey } from "@/server/services/settings/integrations";
import {
  cancelVersion,
  changeRule,
  createRule,
  setRuleActive,
  simulate,
} from "@/server/services/settings/pricing-rules";
import { saveSetting } from "@/server/services/settings/store";
import { saveZone, setZoneActive } from "@/server/services/settings/zones";
import { enumArg } from "@/lib/validation/args";

type R = { ok: true; id?: string; changed?: number } | { ok: false; error: string };
const id = z.uuid();
const bad = { ok: false as const, error: "Invalid request." };

const manage = () => requirePermission("settings.manage");
const refresh = (path = "/admin/settings") => revalidatePath(path, "layout");

export async function saveSettingAction(key: string, value: unknown): Promise<R> {
  const user = await manage();
  if (!isSettingKey(key)) return bad;
  const r = await saveSetting(user, key, value);
  if (r.ok) refresh();
  return r.ok ? { ok: true, changed: r.changed } : { ok: false, error: r.error };
}

export async function addHolidayAction(input: unknown): Promise<R> {
  const user = await manage();
  const r = await addHoliday(user, input);
  if (r.ok) refresh("/admin/settings/company");
  return r;
}
export async function updateHolidayAction(
  holidayId: string,
  patch: { closed?: boolean; isStatutory?: boolean },
): Promise<R> {
  const user = await manage();
  if (!id.safeParse(holidayId).success) return bad;
  const p = z
    .object({ closed: z.boolean().optional(), isStatutory: z.boolean().optional() })
    .safeParse(patch);
  if (!p.success) return bad;
  const r = await updateHoliday(user, holidayId, p.data);
  if (r.ok) refresh("/admin/settings/company");
  return r;
}
export async function deleteHolidayAction(holidayId: string): Promise<R> {
  const user = await manage();
  if (!id.safeParse(holidayId).success) return bad;
  const r = await deleteHoliday(user, holidayId);
  if (r.ok) refresh("/admin/settings/company");
  return r;
}

export async function updateServiceAction(serviceId: string, input: unknown): Promise<R> {
  const user = await manage();
  if (!id.safeParse(serviceId).success) return bad;
  const r = await updateService(user, serviceId, input);
  if (r.ok) refresh("/admin/settings/services");
  return r;
}
export async function saveAddOnAction(addOnId: string | null, input: unknown): Promise<R> {
  const user = await manage();
  if (addOnId !== null && !id.safeParse(addOnId).success) return bad;
  const r = await saveAddOn(user, addOnId, input);
  if (r.ok) refresh("/admin/settings/services");
  return r;
}
export async function deleteAddOnAction(addOnId: string): Promise<R> {
  const user = await manage();
  if (!id.safeParse(addOnId).success) return bad;
  const r = await deleteAddOn(user, addOnId);
  if (r.ok) refresh("/admin/settings/services");
  return r;
}

export async function changeRuleAction(
  ruleId: string,
  input: { amount: string; effective?: string; note?: string },
): Promise<R> {
  const user = await manage();
  if (!id.safeParse(ruleId).success) return bad;
  const r = await changeRule(user, ruleId, input);
  if (r.ok) refresh("/admin/settings/pricing");
  return r;
}
export async function cancelVersionAction(versionId: string): Promise<R> {
  const user = await manage();
  if (!id.safeParse(versionId).success) return bad;
  const r = await cancelVersion(user, versionId);
  if (r.ok) refresh("/admin/settings/pricing");
  return r;
}
export async function setRuleActiveAction(ruleId: string, active: boolean): Promise<R> {
  const user = await manage();
  if (!id.safeParse(ruleId).success || typeof active !== "boolean") return bad;
  const r = await setRuleActive(user, ruleId, active);
  if (r.ok) refresh("/admin/settings/pricing");
  return r;
}
export async function createRuleAction(input: unknown): Promise<R> {
  const user = await manage();
  const r = await createRule(user, input);
  if (r.ok) refresh("/admin/settings/pricing");
  return r;
}

/** Simulator is read-only: anyone who can see settings may price a hypothetical booking. */
export async function simulateAction(input: QuoteInput) {
  await requirePermission("settings.view");
  // Rule versions are picked by the service date (windowStart), exactly like a real booking.
  return simulate(input);
}

export async function saveZoneAction(zoneId: string | null, input: unknown): Promise<R> {
  const user = await manage();
  if (zoneId !== null && !id.safeParse(zoneId).success) return bad;
  const r = await saveZone(user, zoneId, input);
  if (r.ok) refresh("/admin/settings/zones");
  return r;
}
export async function setZoneActiveAction(zoneId: string, active: boolean): Promise<R> {
  const user = await manage();
  if (!id.safeParse(zoneId).success || typeof active !== "boolean") return bad;
  const r = await setZoneActive(user, zoneId, active);
  if (r.ok) refresh("/admin/settings/zones");
  return r;
}

const KEYS = ["stripe", "twilio", "email", "google", "quickbooks", "mailchimp"] as const;
export async function testIntegrationAction(key: string) {
  const user = await manage();
  const k = enumArg(key, KEYS);
  if (!k) return { ok: false, message: "Unknown integration." };
  return testIntegration(k as IntegrationKey, user);
}
