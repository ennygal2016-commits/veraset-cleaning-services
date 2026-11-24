"use server";

/** Invoices & payments + accounting sync actions: zod input, permission gate, then billing/* services. */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requestContext } from "@/server/auth/request-context";
import { requirePermission } from "@/server/auth/current-user";
import { disconnect, saveMapping } from "@/server/services/accounting/qbo-connection";
import { syncOne } from "@/server/services/accounting/qbo-sync";
import { SYNC_ENTITIES } from "@/server/services/accounting/sync-queue";
import {
  applyPromoCode,
  issueCreditNote,
  refundPayment,
  voidInvoice,
} from "@/server/services/billing/adjustments";
import { chargeInvoice } from "@/server/services/billing/charge";
import { sendManualReminders } from "@/server/services/billing/dunning";
import { finaliseInvoice } from "@/server/services/billing/invoices";
import { sendBillingMessage } from "@/server/services/billing/notify";
import {
  applyAccountCredit,
  recordManualPayment,
  redeemGiftCard,
} from "@/server/services/billing/payments";
import { logAudit } from "@/server/services/audit";
import { db } from "@/server/db";

const id = z.uuid();
const cents = z.number().int().positive().max(100_000_000);
type Result = { ok: true; message?: string } | { ok: false; error: string };
const bad = (e: z.ZodError): Result => ({
  ok: false,
  error: e.issues[0]?.message ?? "Check the form.",
});

function refresh() {
  revalidatePath("/admin/invoices", "layout");
  revalidatePath("/admin/clients", "layout");
}
const done = <R extends { ok: boolean }>(r: R) => {
  if (r.ok) refresh();
  return r;
};
async function gate(p: "invoices.edit" | "invoices.refund" | "settings.manage") {
  return { user: await requirePermission(p), ctx: await requestContext() };
}

const paymentSchema = z.object({
  invoiceId: id,
  method: z.enum(["INTERAC", "CHEQUE", "CASH"]),
  amountCents: cents,
  reference: z.string().trim().max(120).default(""),
  receivedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export async function recordPaymentAction(raw: z.input<typeof paymentSchema>): Promise<Result> {
  const { user, ctx } = await gate("invoices.edit");
  const p = paymentSchema.safeParse(raw);
  if (!p.success) return bad(p.error);
  return done(await recordManualPayment(user, p.data, ctx));
}

const CHARGE_COPY: Record<string, string> = {
  paid: "Card charged. The invoice is paid.",
  processing: "The charge is processing.",
  requires_action: "The bank wants the client to confirm (3-D Secure). We emailed them the link.",
  declined: "The card was declined. The client was emailed a pay link.",
};
export async function chargeAgainAction(invoiceId: string): Promise<Result> {
  const { user } = await gate("invoices.edit");
  if (!id.safeParse(invoiceId).success) return { ok: false, error: "Invoice not found." };
  const r = await chargeInvoice(invoiceId, { reason: "manual", actor: { id: user.id } });
  refresh();
  if (r.outcome in CHARGE_COPY)
    return r.outcome === "declined"
      ? { ok: false, error: `${CHARGE_COPY.declined} (${r.message})` }
      : { ok: true, message: CHARGE_COPY[r.outcome] };
  return {
    ok: false,
    error:
      r.message ??
      (r.outcome === "nothing_due"
        ? "Nothing is owing on this invoice."
        : "The card couldn't be charged."),
  };
}

const refundSchema = z.object({
  paymentId: id,
  amountCents: cents,
  reason: z.string().trim().min(3, "Give a reason for the refund.").max(300),
  creditNote: z.boolean().default(true),
});
export async function refundAction(raw: z.input<typeof refundSchema>): Promise<Result> {
  const { user, ctx } = await gate("invoices.refund");
  const p = refundSchema.safeParse(raw);
  if (!p.success) return bad(p.error);
  return done(await refundPayment(user, p.data, ctx));
}

const creditSchema = z.object({
  clientId: id,
  invoiceId: id.nullish(),
  amountCents: cents,
  reason: z.string().trim().min(3, "Give a reason for the credit.").max(300),
  target: z.enum(["invoice", "account"]),
});
export async function creditNoteAction(raw: z.input<typeof creditSchema>): Promise<Result> {
  const { user, ctx } = await gate("invoices.refund");
  const p = creditSchema.safeParse(raw);
  if (!p.success) return bad(p.error);
  return done(await issueCreditNote(user, p.data, ctx));
}

export async function voidInvoiceAction(invoiceId: string, reason: string): Promise<Result> {
  const { user, ctx } = await gate("invoices.edit");
  const p = z
    .object({
      invoiceId: id,
      reason: z.string().trim().min(3, "Give a reason for voiding.").max(300),
    })
    .safeParse({ invoiceId, reason });
  if (!p.success) return bad(p.error);
  return done(await voidInvoice(user, p.data.invoiceId, p.data.reason, ctx));
}

export async function sendInvoiceAction(invoiceId: string): Promise<Result> {
  const { user, ctx } = await gate("invoices.edit");
  if (!id.safeParse(invoiceId).success) return { ok: false, error: "Invoice not found." };
  const inv = await db.invoice.findFirst({
    where: { id: invoiceId, deletedAt: null },
    select: { status: true },
  });
  if (!inv || ["DRAFT", "VOID"].includes(inv.status))
    return { ok: false, error: "Finalise the invoice before sending it." };
  const r = await sendBillingMessage(invoiceId, "issued");
  if (!r.emails) return { ok: false, error: "The client has no billing email address." };
  await db.invoice.update({ where: { id: invoiceId }, data: { sentAt: new Date() } });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "Invoice",
    entityId: invoiceId,
    after: { emailed: r.emails },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return done({
    ok: true,
    message: `Invoice emailed to ${r.emails} recipient${r.emails === 1 ? "" : "s"}.`,
  });
}

export async function bulkRemindAction(invoiceIds: string[]): Promise<Result> {
  const { user } = await gate("invoices.edit");
  const p = z.array(id).min(1, "Select invoices first.").max(200).safeParse(invoiceIds);
  if (!p.success) return bad(p.error);
  const r = await sendManualReminders(user, p.data);
  return done({
    ok: true,
    message: `Sent ${r.sent} reminder${r.sent === 1 ? "" : "s"}${r.skipped ? ` · ${r.skipped} skipped (paid, draft or no contact)` : ""}.`,
  });
}

export async function finaliseInvoiceAction(invoiceId: string): Promise<Result> {
  const { user } = await gate("invoices.edit");
  if (!id.safeParse(invoiceId).success) return { ok: false, error: "Invoice not found." };
  const r = await finaliseInvoice(invoiceId, { actor: { id: user.id } });
  return done(r.ok ? { ok: true, message: `Issued as ${r.number}.` } : r);
}

const codeSchema = z.object({
  invoiceId: id,
  code: z.string().trim().min(2, "Enter a code.").max(40),
});
export async function promoCodeAction(invoiceId: string, code: string): Promise<Result> {
  const { user, ctx } = await gate("invoices.edit");
  const p = codeSchema.safeParse({ invoiceId, code });
  if (!p.success) return bad(p.error);
  return done(await applyPromoCode(user, p.data.invoiceId, p.data.code, ctx));
}
export async function giftCardAction(invoiceId: string, code: string): Promise<Result> {
  const { user } = await gate("invoices.edit");
  const p = codeSchema.safeParse({ invoiceId, code });
  if (!p.success) return bad(p.error);
  return done(await redeemGiftCard(user, p.data.invoiceId, p.data.code));
}
export async function applyCreditAction(invoiceId: string): Promise<Result> {
  const { user } = await gate("invoices.edit");
  if (!id.safeParse(invoiceId).success) return { ok: false, error: "Invoice not found." };
  const applied = await db.$transaction((tx) => applyAccountCredit(tx, invoiceId, { id: user.id }));
  return done(
    applied
      ? { ok: true, message: `Applied $${(applied / 100).toFixed(2)} of account credit.` }
      : { ok: false, error: "No account credit to apply." },
  );
}

// ── QuickBooks ─────────────────────────────────────────────────────────────────────────────────
export async function saveQboMappingAction(raw: unknown): Promise<Result> {
  const { user, ctx } = await gate("settings.manage");
  const r = await saveMapping(user, raw, ctx);
  revalidatePath("/admin/settings/accounting");
  return r;
}
export async function disconnectQboAction(): Promise<Result> {
  const { user, ctx } = await gate("settings.manage");
  const r = await disconnect(user, ctx);
  revalidatePath("/admin/settings/accounting");
  return r;
}
export async function syncNowAction(entity: string, entityId: string): Promise<Result> {
  const { user, ctx } = await gate("invoices.edit");
  const p = z
    .object({ entity: z.enum(SYNC_ENTITIES), entityId: id })
    .safeParse({ entity, entityId });
  if (!p.success) return bad(p.error);
  const r = await syncOne(p.data.entity, p.data.entityId);
  await logAudit({
    actor: user,
    action: "UPDATE",
    entity: "SyncRecord",
    entityId: p.data.entityId,
    reason: `QuickBooks sync now (${p.data.entity})`,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  refresh();
  revalidatePath("/admin/settings/accounting");
  return r.status === "SYNCED" || r.status === "SKIPPED"
    ? {
        ok: true,
        message: r.status === "SYNCED" ? "Synced to QuickBooks." : `Skipped: ${r.lastError}`,
      }
    : { ok: false, error: r.lastError ?? "Sync failed." };
}
