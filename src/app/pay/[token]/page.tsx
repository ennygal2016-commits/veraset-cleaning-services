import { notFound } from "next/navigation";
import { FileDown } from "lucide-react";

import { formatCents } from "@/lib/money";
import { PayLinkForm } from "@/components/billing/pay-link-form";
import { Logo } from "@/components/ui/logo";
import { StatusChip } from "@/components/ui/status-chip";
import { payPageData } from "@/server/services/billing/pay-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pay your invoice", robots: { index: false, follow: false } };

const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(d);

/** Login-free invoice payment from the emailed link (signed token). Also completes 3-D Secure challenges. */
export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ payment_intent?: string }>;
}) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const d = await payPageData(token);
  if (!d) notFound();
  const inv = d.invoice;
  return (
    <div className="min-h-dvh bg-ground">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
          <Logo size="sm" />
          <span className="text-sm text-ink-2">Secure payment</span>
        </div>
      </header>
      <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8">
        <section
          aria-labelledby="inv-h"
          className="flex flex-col gap-4 rounded-card border border-line bg-surface p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 id="inv-h" className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
              Invoice {inv.number}
            </h1>
            <StatusChip kind="invoice" status={inv.status.toLowerCase() as "paid"} />
          </div>
          <p className="text-ink-2">
            From {d.company.name} to {d.billedTo} · Issued {day(inv.issueDate)} · Due{" "}
            {day(inv.dueDate)}
          </p>
          <table className="w-full text-[15px]">
            <caption className="sr-only">Invoice lines</caption>
            <thead>
              <tr className="border-b border-line text-left text-sm text-ink-muted">
                <th className="py-2 font-semibold">Description</th>
                <th className="py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.id} className="border-b border-line">
                  <td className="py-2 pr-3">{l.description}</td>
                  <td className="py-2 text-right tabular-nums">{formatCents(l.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="ml-auto grid w-60 grid-cols-2 gap-y-1 text-[15px] tabular-nums">
            <dt className="text-ink-2">Subtotal</dt>
            <dd className="text-right">{formatCents(inv.subtotalCents)}</dd>
            {inv.discountCents > 0 && (
              <>
                <dt className="text-ink-2">Discount</dt>
                <dd className="text-right">{formatCents(-inv.discountCents)}</dd>
              </>
            )}
            <dt className="text-ink-2">HST {inv.taxRateBps / 100}%</dt>
            <dd className="text-right">{formatCents(inv.taxCents)}</dd>
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold">{formatCents(inv.totalCents)}</dd>
            <dt className="font-semibold">Balance due</dt>
            <dd className="text-right font-display text-lg font-bold" data-testid="pay-balance">
              {formatCents(inv.balanceCents)}
            </dd>
          </dl>
          <a
            href={`/pay/${encodeURIComponent(token)}/pdf`}
            className="inline-flex min-h-11 w-fit items-center gap-2 font-semibold text-green underline"
          >
            <FileDown aria-hidden className="size-4" /> Download PDF
          </a>
        </section>
        <section
          aria-labelledby="pay-h"
          className="flex flex-col gap-4 rounded-card border border-line bg-surface p-6"
        >
          <h2 id="pay-h" className="font-display text-xl font-bold text-ink">
            {inv.balanceCents > 0 ? "Pay now" : "Nothing to pay"}
          </h2>
          {inv.balanceCents > 0 ? (
            sp.payment_intent ? (
              <p role="status" className="text-ink-2">
                We&apos;re confirming your payment. Refresh in a moment; a receipt will arrive by
                email.
              </p>
            ) : (
              <PayLinkForm
                token={token}
                balanceCents={inv.balanceCents}
                pendingAuth={d.pendingAuth}
              />
            )
          ) : (
            <p className="text-ink-2">
              {inv.status === "PAID"
                ? "This invoice is paid in full. Thank you!"
                : "This invoice has no balance to pay."}
            </p>
          )}
          <p className="text-sm text-ink-muted">
            Prefer Interac e-Transfer? Send it to {d.company.email ?? "our billing email"} with{" "}
            {inv.number} in the message.{d.company.phone ? ` Questions: ${d.company.phone}.` : ""}
          </p>
        </section>
      </main>
    </div>
  );
}
