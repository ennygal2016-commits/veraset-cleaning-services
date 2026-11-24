"use server";

/** Reports actions: ad spend (leads.edit), data refresh (reports.view), schedules (permission of the report). */
import { revalidatePath, revalidateTag } from "next/cache";

import { REPORT_BY_KEY } from "@/lib/reports/registry";
import { can } from "@/server/auth/can";
import { getCurrentUser, requirePermission } from "@/server/auth/current-user";
import { refreshReportViews } from "@/server/services/reports/clients";
import { REPORTS_TAG } from "@/server/services/reports/context";
import { saveAdSpend } from "@/server/services/reports/leads";
import {
  deleteSchedule,
  saveSchedule,
  sendScheduleNow,
  type ScheduleInput,
} from "@/server/services/reports/schedules";
import { uuidArg as uuid } from "@/lib/validation/args";
import { z } from "zod";
import { logAudit } from "@/server/services/audit";

const adSpendInput = z.object({
  month: z.string().max(10),
  source: z.string().max(40),
  amount: z.coerce.number().min(0).max(10_000_000),
  note: z.string().max(300).optional(),
});

export async function saveAdSpendAction(input: {
  month: string;
  source: string;
  amount: number;
  note?: string;
}) {
  const user = await requirePermission("leads.edit");
  const p = adSpendInput.safeParse(input);
  if (!p.success) return { ok: false as const, error: "Enter a month, a source and an amount." };
  const r = await saveAdSpend(user, {
    month: p.data.month,
    source: p.data.source,
    amountCents: Math.round(p.data.amount * 100),
    note: p.data.note,
  });
  if (r.ok) {
    revalidateTag(`${REPORTS_TAG}:leads`);
    revalidatePath("/admin/reports/leads");
  }
  return r;
}

export async function refreshReportsAction() {
  const user = await requirePermission("reports.view");
  const at = await refreshReportViews();
  await logAudit({
    actor: user,
    action: "UPDATE",
    entity: "ReportData",
    reason: "Refresh report data",
  });
  revalidateTag(REPORTS_TAG);
  revalidatePath("/admin/reports", "layout");
  return { ok: true as const, at };
}

/** Scheduling a report needs the report's own permission. */
async function schedulerFor(reportKey: string) {
  const def = REPORT_BY_KEY.get(reportKey);
  const user = await getCurrentUser();
  if (!def || !user || !can(user, "admin.access") || !can(user, def.permission)) return null;
  return user;
}

export async function saveScheduleAction(input: ScheduleInput) {
  const user = await schedulerFor(String(input.reportKey ?? ""));
  if (!user) return { ok: false as const, error: "You can't schedule this report." };
  const r = await saveSchedule(user, input);
  if (r.ok) revalidatePath("/admin/reports/schedules");
  return r;
}

export async function deleteScheduleAction(id: string, reportKey: string) {
  const user = await schedulerFor(String(reportKey ?? ""));
  if (!user) return { ok: false as const, error: "You can't change this schedule." };
  const r = await deleteSchedule(user, uuid(id));
  revalidatePath("/admin/reports/schedules");
  return r;
}

export async function sendScheduleNowAction(id: string, reportKey: string) {
  const user = await schedulerFor(String(reportKey ?? ""));
  if (!user) return { ok: false as const, error: "You can't send this schedule." };
  const r = await sendScheduleNow(user, uuid(id));
  revalidatePath("/admin/reports/schedules");
  return r;
}
