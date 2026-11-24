/**
 * Client billing messages through the notification engine: invoice issued (pay link or auto-pay note),
 * receipt, card needs authentication (3-D Secure link), card declined and dunning reminders (email +
 * SMS). Recipients: billing contacts, else the primary contact (engine "client" recipient, billing).
 * Wording lives in Settings → Notifications (events invoice.*).
 */
import "server-only";

import { balanceOf } from "@/lib/billing/invoice-math";
import { formatCents } from "@/lib/money";
import { db } from "@/server/db";
import { notify } from "@/server/services/notify/engine";

import { payUrl } from "./pay-link";

export type BillingMessage =
  "issued" | "issued_autopay" | "receipt" | "auth_required" | "declined" | "reminder";

const EVENT: Record<BillingMessage, string> = {
  issued: "invoice.issued",
  issued_autopay: "invoice.issued",
  receipt: "invoice.receipt",
  auth_required: "invoice.auth_required",
  declined: "invoice.payment_failed",
  reminder: "invoice.overdue",
};
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(d);

/** Sends one billing message; returns how many emails/SMS were queued or sent. Never throws on a failed send. */
export async function sendBillingMessage(
  invoiceId: string,
  kind: BillingMessage,
  extra: { step?: number; amountCents?: number; reason?: string; sms?: boolean } = {},
) {
  const inv = await db.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      id: true,
      number: true,
      clientId: true,
      totalCents: true,
      amountPaidCents: true,
      creditedCents: true,
      dueDate: true,
    },
  });
  const balance = balanceOf(inv);
  const data = {
    invoice: {
      number: inv.number,
      total: formatCents(inv.totalCents),
      balance: formatCents(balance),
      dueDate: day(inv.dueDate),
      reason: extra.reason ?? "card declined",
      paymentNote:
        kind === "issued_autopay"
          ? "You're on auto-pay, so we'll charge the card on file. No action needed."
          : balance > 0
            ? `Amount due: ${formatCents(balance)} by ${day(inv.dueDate)}.`
            : "It's already paid in full. Thank you!",
      balanceNote:
        balance > 0
          ? `Remaining balance: ${formatCents(balance)}.`
          : "Your invoice is paid in full. Thank you!",
    },
    payment: { amount: formatCents(extra.amountCents ?? inv.amountPaidCents) },
    payUrl: payUrl(inv.id),
  };
  // Reminders: one per dunning step; receipts per amount; others once per invoice state.
  const dedupe =
    kind === "reminder"
      ? `${inv.id}:${extra.step ?? 1}:${Date.now()}`
      : kind === "receipt"
        ? `${inv.id}:${inv.amountPaidCents}`
        : `${inv.id}:${kind}:${Date.now()}`;
  let ids: string[] = [];
  try {
    ids = await notify(EVENT[kind], { client: inv.clientId, billing: true }, data, {
      entity: { type: "Invoice", id: inv.id },
      dedupe,
      channels: extra.sms === false ? ["EMAIL"] : undefined,
    });
  } catch (err) {
    console.error(`[billing] ${kind} ${inv.number} failed: ${(err as Error).message}`);
  }
  const rows = await db.notification.findMany({
    where: { id: { in: ids }, status: { in: ["QUEUED", "SENT", "DELIVERED"] } },
    select: { channel: true },
  });
  return {
    emails: rows.filter((r) => r.channel === "EMAIL").length,
    sms: rows.filter((r) => r.channel === "SMS").length,
  };
}
