import Link from "next/link";
import { FileDown } from "lucide-react";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { StatusChip } from "@/components/ui/status-chip";
import type { InvoiceDetail } from "@/server/services/billing/admin-invoices";

import {
  ApplyCreditButton,
  ChargeAgainButton,
  CodeForm,
  FinaliseButton,
  SendInvoiceButton,
  SyncNowButton,
} from "./invoice-buttons";
import { CreditNoteDialog, RecordPaymentDialog, RefundDialog, VoidDialog } from "./invoice-dialogs";

const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
const at = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const METHOD: Record<string, string> = {
  CARD: "Card",
  INTERAC: "e-Transfer",
  CHEQUE: "Cheque",
  CASH: "Cash",
  ACCOUNT_CREDIT: "Account credit",
  GIFT_CARD: "Gift card",
};
const PAY_STATUS: Record<string, string> = {
  PENDING: "Processing",
  SUCCEEDED: "Received",
  FAILED: "Failed",
  REQUIRES_ACTION: "Waiting for 3-D Secure",
  REFUNDED: "Refunded",
  PARTIALLY_REFUNDED: "Partly refunded",
};
const SYNC: Record<string, string> = {
  PENDING: "Pending",
  SYNCED: "Synced",
  FAILED: "Error",
  SKIPPED: "Skipped",
};
const h3 = "font-display text-base font-bold text-ink";

type Perms = { edit: boolean; refund: boolean; stripe: boolean; qbo: boolean };

/** Drawer body: header + actions, lines and totals, payments (refunds), credit notes, QuickBooks status, history. */
export function InvoicePanel({
  inv,
  perms,
  today,
}: {
  inv: InvoiceDetail;
  perms: Perms;
  today: string;
}) {
  const open = ["SENT", "PARTIAL", "OVERDUE"].includes(inv.status);
  const label =
    inv.status === "DRAFT"
      ? `Draft for ${inv.periodStart ? new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "long", year: "numeric" }).format(inv.periodStart) : "next invoice"}`
      : inv.number;
  const counted = inv.payments.filter((p) =>
    ["SUCCEEDED", "PARTIALLY_REFUNDED", "REFUNDED"].includes(p.status),
  );
  const syncFor = (id: string) => inv.sync.find((s) => s.entityId === id);
  return (
    <div className="flex flex-col gap-6 p-6" data-testid="invoice-panel">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-2xl font-bold text-ink">{label}</h2>
          <StatusChip kind="invoice" status={inv.status.toLowerCase() as "paid"} />
        </div>
        <p className="text-ink-2">
          <Link
            href={`/admin/clients/${inv.client.id}/invoices`}
            className="font-semibold text-ink underline"
          >
            {inv.client.companyName ?? inv.client.displayName}
          </Link>
          {" · "}Issued {day(inv.issueDate)} · Due {day(inv.dueDate)}
          {inv.client.autoPay ? " · Auto-pay" : ""}
        </p>
        <dl className="mt-2 grid grid-cols-3 gap-3 rounded-card-admin bg-admin-ground p-4">
          <div>
            <dt className="text-xs font-semibold text-ink-muted uppercase">Total</dt>
            <dd className="font-display text-xl font-bold tabular-nums">
              {formatCents(inv.totalCents)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-ink-muted uppercase">Paid</dt>
            <dd className="font-display text-xl font-bold tabular-nums">
              {formatCents(inv.amountPaidCents + inv.creditedCents)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-ink-muted uppercase">Balance</dt>
            <dd
              className={cn(
                "font-display text-xl font-bold tabular-nums",
                inv.balanceCents > 0 && inv.status === "OVERDUE" && "text-coral",
              )}
              data-testid="invoice-balance"
            >
              {formatCents(inv.balanceCents)}
            </dd>
          </div>
        </dl>
        {inv.lastChargeError && open && (
          <p
            role="status"
            className="rounded-xl bg-coral-tint px-3 py-2 text-sm font-medium text-coral"
          >
            Last card attempt: {inv.lastChargeError}
          </p>
        )}
      </header>

      <section aria-label="Invoice actions" className="flex flex-wrap gap-2">
        {perms.edit && inv.status === "DRAFT" && <FinaliseButton invoiceId={inv.id} />}
        {perms.edit && open && perms.stripe && inv.client.stripeCustomerId && (
          <ChargeAgainButton invoiceId={inv.id} />
        )}
        {perms.edit && open && (
          <RecordPaymentDialog invoiceId={inv.id} balanceCents={inv.balanceCents} today={today} />
        )}
        {perms.edit && !["DRAFT", "VOID"].includes(inv.status) && (
          <SendInvoiceButton invoiceId={inv.id} />
        )}
        {inv.status !== "DRAFT" && (
          <a
            href={`/admin/invoices/${inv.id}/pdf`}
            className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
          >
            <FileDown aria-hidden className="size-4" /> PDF
          </a>
        )}
        {perms.refund && open && (
          <CreditNoteDialog
            clientId={inv.client.id}
            invoiceId={inv.id}
            balanceCents={inv.balanceCents}
          />
        )}
        {perms.edit && open && inv.client.creditBalanceCents > 0 && (
          <ApplyCreditButton
            invoiceId={inv.id}
            label={`Use ${formatCents(inv.client.creditBalanceCents)} credit`}
          />
        )}
        {perms.edit &&
          !["VOID", "PAID", "REFUNDED"].includes(inv.status) &&
          inv.amountPaidCents === 0 &&
          inv.creditedCents === 0 && (
            <VoidDialog invoiceId={inv.id} number={inv.status === "DRAFT" ? "draft" : inv.number} />
          )}
      </section>
      {perms.edit && (open || inv.status === "DRAFT") && (
        <CodeForm invoiceId={inv.id} allowPromo={!inv.promoId} />
      )}

      <section aria-labelledby="lines-h" className="flex flex-col gap-2">
        <h3 id="lines-h" className={h3}>
          Lines
        </h3>
        <table className="w-full text-[15px]">
          <caption className="sr-only">Invoice lines</caption>
          <thead>
            <tr className="border-b border-line text-left text-sm text-ink-muted">
              <th className="py-2 font-semibold">Description</th>
              <th className="py-2 text-right font-semibold">Qty</th>
              <th className="py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l) => (
              <tr key={l.id} className="border-b border-line">
                <td className="py-2 pr-2">
                  {l.description}
                  {l.job && (
                    <>
                      {" "}
                      ·{" "}
                      <Link href={`/admin/jobs/${l.job.id}`} className="text-green underline">
                        J-{l.job.number}
                      </Link>
                    </>
                  )}
                  {!l.taxable && <span className="text-ink-muted"> (no HST)</span>}
                </td>
                <td className="py-2 text-right tabular-nums">{l.quantity}</td>
                <td className="py-2 text-right tabular-nums">{formatCents(l.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="ml-auto grid w-64 grid-cols-2 gap-x-4 gap-y-1 text-[15px] tabular-nums">
          <dt className="text-ink-2">Subtotal</dt>
          <dd className="text-right">{formatCents(inv.subtotalCents)}</dd>
          {inv.discountCents > 0 && (
            <>
              <dt className="text-ink-2">Discount{inv.promo ? ` (${inv.promo.code})` : ""}</dt>
              <dd className="text-right">{formatCents(-inv.discountCents)}</dd>
            </>
          )}
          <dt className="text-ink-2">HST {inv.taxRateBps / 100}%</dt>
          <dd className="text-right">{formatCents(inv.taxCents)}</dd>
          <dt className="font-semibold">Total</dt>
          <dd className="text-right font-semibold">{formatCents(inv.totalCents)}</dd>
        </dl>
      </section>

      <section aria-labelledby="pay-h" className="flex flex-col gap-2">
        <h3 id="pay-h" className={h3}>
          Payments
        </h3>
        {!inv.payments.length && <p className="text-ink-muted">No payments yet.</p>}
        <ul className="flex flex-col gap-2">
          {inv.payments.map((p) => {
            const refunded = p.refunds
              .filter((r) => r.status !== "FAILED")
              .reduce((s, r) => s + r.amountCents, 0);
            const s = syncFor(p.id);
            return (
              <li
                key={p.id}
                className="flex flex-col gap-1 rounded-xl border border-line p-3"
                data-payment-method={p.method}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {formatCents(p.amountCents)} · {METHOD[p.method] ?? p.method}
                    {p.reference ? ` · ${p.reference}` : ""}
                  </span>
                  <span
                    className={cn(
                      "text-sm font-semibold",
                      p.status === "FAILED"
                        ? "text-coral"
                        : p.status === "REQUIRES_ACTION"
                          ? "text-sun-ink"
                          : "text-ink-2",
                    )}
                  >
                    {PAY_STATUS[p.status] ?? p.status}
                  </span>
                </div>
                <span className="text-sm text-ink-muted">
                  {at(p.receivedAt ?? p.createdAt)}
                  {p.failureReason ? ` · ${p.failureReason}` : ""}
                  {s ? ` · QuickBooks: ${SYNC[s.status]}` : ""}
                </span>
                {p.refunds.map((r) => (
                  <span key={r.id} className="text-sm text-ink-2">
                    Refund {formatCents(r.amountCents)} · {r.status.toLowerCase()} · {r.reason}
                  </span>
                ))}
                {perms.refund && counted.includes(p) && p.amountCents - refunded > 0 && (
                  <div>
                    <RefundDialog
                      paymentId={p.id}
                      refundableCents={p.amountCents - refunded}
                      label={`${formatCents(p.amountCents)} ${METHOD[p.method] ?? ""}`}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {inv.creditNotes.length > 0 && (
        <section aria-labelledby="cn-h" className="flex flex-col gap-2">
          <h3 id="cn-h" className={h3}>
            Credit notes
          </h3>
          <ul className="flex flex-col gap-1 text-[15px]">
            {inv.creditNotes.map((c) => (
              <li key={c.id}>
                {c.number} · {formatCents(c.amountCents + c.taxCents)} (incl.{" "}
                {formatCents(c.taxCents)} HST) · {c.status.toLowerCase()} · {c.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      {perms.qbo && (
        <section aria-labelledby="qbo-h" className="flex flex-col gap-2">
          <h3 id="qbo-h" className={h3}>
            QuickBooks
          </h3>
          {(() => {
            const s = syncFor(inv.id);
            return (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3"
                data-testid="invoice-sync"
              >
                <span className="text-[15px]">
                  <span
                    className={cn(
                      "font-semibold",
                      s?.status === "SYNCED"
                        ? "text-green-dark"
                        : s?.status === "FAILED"
                          ? "text-coral"
                          : "text-ink",
                    )}
                  >
                    {s ? SYNC[s.status] : "Not synced"}
                  </span>
                  {s?.externalId ? ` · QBO #${s.externalId}` : ""}
                  {s?.syncedAt ? ` · ${at(s.syncedAt)}` : ""}
                  {s?.lastError && <span className="block text-sm text-coral">{s.lastError}</span>}
                </span>
                {perms.edit && inv.status !== "DRAFT" && (
                  <SyncNowButton entity="Invoice" entityId={inv.id} />
                )}
              </div>
            );
          })()}
        </section>
      )}

      {inv.history.length > 0 && (
        <section aria-labelledby="hist-h" className="flex flex-col gap-2">
          <h3 id="hist-h" className={h3}>
            History
          </h3>
          <ol className="flex flex-col gap-1 text-sm text-ink-2">
            {inv.history.map((h) => (
              <li key={h.id}>
                {at(h.createdAt)} · {h.action.toLowerCase()} · {summarise(h.after)}
                {h.reason ? ` · ${h.reason}` : ""}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function summarise(after: unknown) {
  if (!after || typeof after !== "object") return "";
  return Object.entries(after as Record<string, unknown>)
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(", ");
}
