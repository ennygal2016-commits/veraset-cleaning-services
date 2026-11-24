/**
 * Payroll export: generic CSV (one row per person) or a Wagepoint-style earnings import (one row
 * per earning line, employees only; contractors get PDF statements instead). Exporting stores the
 * file, records a PayrollExport with totals, and locks the period (EXPORTED). Re-exports of an
 * exported period are allowed (same numbers) but nothing in it can change.
 */
import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { toCsv } from "@/lib/csv";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { LOCAL_UPLOAD_DIR, putPrivateObject } from "@/server/integrations/storage";
import { logAudit } from "@/server/services/audit";

import { getTimesheet, type PayrollResult, type Timesheet } from "./payroll";
import type { PayLine } from "./payroll-engine";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };
export type ExportFormat = "generic" | "wagepoint";

const dollars = (c: number) => (c / 100).toFixed(2);
const hours = (m: number) => (m / 60).toFixed(2);
const sum = (lines: PayLine[], ...codes: PayLine["code"][]) =>
  lines.filter((l) => codes.includes(l.code)).reduce((s, l) => s + l.amountCents, 0);

export function genericCsv(sheet: Timesheet) {
  const head = [
    "Employee #",
    "Name",
    "Type",
    "Pay rule",
    "Regular hours",
    "Overtime hours",
    "Travel hours",
    "Holiday hours worked",
    "Regular $",
    "Travel $",
    "Overtime $",
    "Public holiday pay $",
    "Holiday premium $",
    "Per-job / % $",
    "Bonus $",
    "Tips $",
    "Gross $",
    "Mileage $",
    "Reimbursements $",
    "Deductions $",
    "Total $",
  ];
  const rows = sheet.rows
    .filter((r) => r.pay)
    .map((r) => {
      const p = r.pay!;
      return [
        r.staff.employeeNumber ?? "",
        r.name,
        r.staff.employmentType,
        r.rule?.name ?? "",
        hours(p.regularMinutes - Math.min(p.travelMinutes, p.regularMinutes)),
        hours(p.overtimeMinutes),
        hours(p.travelMinutes),
        hours(p.holidayWorkedMinutes),
        dollars(sum(p.lines, "REG")),
        dollars(sum(p.lines, "TRAVEL")),
        dollars(sum(p.lines, "OT", "OT_PREMIUM")),
        dollars(sum(p.lines, "STAT")),
        dollars(sum(p.lines, "STAT_PREMIUM")),
        dollars(sum(p.lines, "PER_JOB", "PERCENT")),
        dollars(sum(p.lines, "BONUS")),
        dollars(sum(p.lines, "TIPS")),
        dollars(p.grossCents),
        dollars(sum(p.lines, "MILEAGE")),
        dollars(sum(p.lines, "REIMBURSEMENT")),
        dollars(p.deductionsCents),
        dollars(p.totalCents),
      ];
    });
  return toCsv([head, ...rows]);
}

/** Wagepoint-style earnings import. Verify the earning codes against your Wagepoint company set-up. */
export const WAGEPOINT_CODES: Record<PayLine["code"], string> = {
  REG: "Regular",
  TRAVEL: "Regular",
  OT: "Overtime",
  OT_PREMIUM: "Overtime",
  STAT: "Stat Holiday",
  STAT_PREMIUM: "Stat Holiday Premium",
  PER_JOB: "Piece Rate",
  PERCENT: "Piece Rate",
  BONUS: "Bonus",
  TIPS: "Tips",
  MILEAGE: "Mileage Reimbursement",
  REIMBURSEMENT: "Expense Reimbursement",
  DEDUCTION: "Deduction",
};

export function wagepointCsv(sheet: Timesheet) {
  const head = [
    "Employee Number",
    "First Name",
    "Last Name",
    "Earning Type",
    "Hours",
    "Rate",
    "Amount",
    "Period Start",
    "Period End",
  ];
  const start = sheet.period.startDate.toISOString().slice(0, 10);
  const end = sheet.period.endDate.toISOString().slice(0, 10);
  const rows = sheet.rows
    .filter((r) => r.pay && r.staff.employmentType === "EMPLOYEE")
    .flatMap((r) =>
      r.pay!.lines.map((l) => [
        r.staff.employeeNumber ?? "",
        r.staff.preferredName ?? r.staff.firstName,
        r.staff.lastName,
        WAGEPOINT_CODES[l.code],
        l.minutes != null ? hours(l.minutes) : "",
        l.rateCents != null ? dollars(l.rateCents) : "",
        dollars(l.amountCents),
        start,
        end,
      ]),
    );
  return toCsv([head, ...rows]);
}

export function exportTotals(sheet: Timesheet) {
  const pays = sheet.rows.map((r) => r.pay).filter((p): p is NonNullable<typeof p> => Boolean(p));
  return {
    staff: pays.length,
    regularMinutes: pays.reduce((s, p) => s + p.regularMinutes, 0),
    overtimeMinutes: pays.reduce((s, p) => s + p.overtimeMinutes, 0),
    grossCents: pays.reduce((s, p) => s + p.grossCents, 0),
    nonTaxableCents: pays.reduce((s, p) => s + p.nonTaxableCents, 0),
    deductionsCents: pays.reduce((s, p) => s + p.deductionsCents, 0),
    totalCents: pays.reduce((s, p) => s + p.totalCents, 0),
    contractors: sheet.rows.filter((r) => r.staff.employmentType === "CONTRACTOR" && r.pay).length,
  };
}

export async function exportPeriod(
  user: Actor,
  periodId: string,
  format: ExportFormat,
  ctx: Ctx = {},
): Promise<PayrollResult<{ exportId: string }>> {
  if (!can(user, "payroll.export") || !z.uuid().safeParse(periodId).success)
    return { ok: false, error: "You don't have permission to export payroll." };
  const sheet = await getTimesheet(periodId);
  if (!sheet) return { ok: false, error: "Pay period not found." };
  if (!["APPROVED", "EXPORTED"].includes(sheet.period.status))
    return { ok: false, error: "Approve the pay period before exporting." };
  const csv = format === "wagepoint" ? wagepointCsv(sheet) : genericCsv(sheet);
  const now = ctx.now ?? new Date();
  const key = `payroll/${sheet.period.startDate.toISOString().slice(0, 10)}/${format}-${now.getTime()}.csv`;
  await putPrivateObject(key, new TextEncoder().encode(`﻿${csv}`), "text/csv");
  const totals = exportTotals(sheet);
  const exp = await db.$transaction(async (tx) => {
    const e = await tx.payrollExport.create({
      data: {
        payPeriodId: periodId,
        provider: format === "wagepoint" ? "wagepoint" : "csv",
        status: "GENERATED",
        fileKey: key,
        totals,
        generatedById: user.id,
      },
    });
    if (sheet.period.status === "APPROVED")
      await tx.payPeriod.update({
        where: { id: periodId },
        data: { status: "EXPORTED", lockedAt: now, lockedById: user.id },
      });
    await logAudit(
      {
        actor: { id: user.id },
        action: "EXPORT",
        entity: "PayPeriod",
        entityId: periodId,
        after: { format, exportId: e.id, ...totals, locked: true },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return e;
  });
  return { ok: true, exportId: exp.id };
}

/** File bytes for a stored export (local driver reads .uploads; S3 deployments use a signed URL). */
export async function readExportFile(key: string): Promise<Buffer | null> {
  try {
    return await readFile(path.join(LOCAL_UPLOAD_DIR, key));
  } catch {
    return null;
  }
}
