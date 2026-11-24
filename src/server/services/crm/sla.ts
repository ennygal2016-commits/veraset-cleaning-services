/** Lead first-response SLA (PRD §7.2): Setting "support.sla".leadResponseBusinessHours, default 4. */
import "server-only";

import { slaDueAt } from "@/lib/leads";
import { db } from "@/server/db";

export async function leadSlaHours(): Promise<number> {
  const row = await db.setting.findUnique({ where: { key: "support.sla" } });
  const hours = Number(
    (row?.value as { leadResponseBusinessHours?: unknown } | null)?.leadResponseBusinessHours,
  );
  return Number.isFinite(hours) && hours > 0 && hours <= 72 ? hours : 4;
}

export async function leadSlaDueAt(from: Date = new Date()): Promise<Date> {
  return slaDueAt(from, await leadSlaHours());
}
