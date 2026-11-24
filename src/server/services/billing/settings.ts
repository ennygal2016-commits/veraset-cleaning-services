/** Billing settings (Setting rows) with safe defaults, and gapless document numbers. */
import "server-only";

import type { Prisma } from "@prisma/client";

import { parseDunning, type DunningSettings } from "@/lib/billing/dunning";
import { db } from "@/server/db";

type Tx = Prisma.TransactionClient | typeof db;

export type CompanyProfile = {
  name?: string;
  phone?: string;
  email?: string;
  hstNumber?: string;
  addressLine?: string;
};

export type BillingSettings = {
  taxRateBps: number;
  company: CompanyProfile;
  /** Day of the month (1–28) the commercial monthly invoices are finalised for the previous month */
  monthlyInvoiceDay: number;
  /** Charge auto-pay clients as soon as an invoice is issued */
  autoChargeOnIssue: boolean;
  lockoutFeeCents: number;
  dunning: DunningSettings;
};

export async function getBillingSettings(tx: Tx = db): Promise<BillingSettings> {
  const rows = await tx.setting.findMany({
    where: { key: { in: ["tax", "company.profile", "billing", "policy.lockout", "dunning"] } },
  });
  const v = (k: string) => (rows.find((r) => r.key === k)?.value ?? {}) as Record<string, unknown>;
  const billing = v("billing");
  const day = Number(billing.monthlyInvoiceDay);
  return {
    taxRateBps: Number(v("tax").rateBps) || 1300,
    company: v("company.profile") as CompanyProfile,
    monthlyInvoiceDay: Number.isInteger(day) && day >= 1 && day <= 28 ? day : 1,
    autoChargeOnIssue: billing.autoChargeOnIssue !== false,
    lockoutFeeCents: Math.max(0, Number(v("policy.lockout").feeCents) || 0),
    dunning: parseDunning(rows.find((r) => r.key === "dunning")?.value),
  };
}

/** Next value of a named sequence, incremented in the caller's transaction (rolls back with it). */
export async function nextSequence(
  tx: Tx,
  key: "invoice" | "credit_note" | "purchase_order" | "key",
): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "NumberSequence" ("key", "value", "updatedAt") VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET "value" = "NumberSequence"."value" + 1, "updatedAt" = now()
    RETURNING "value"`;
  return Number(rows[0]!.value);
}

/** Serialises invoice writes per client (monthly draft append, auto-credit) inside a transaction. */
export async function lockClientBilling(tx: Prisma.TransactionClient, clientId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing:${clientId}`}))`;
}
