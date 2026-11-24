import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { CheckCircle2, Download } from "lucide-react";

import { formatCents } from "@/lib/money";
import { quoteLabel } from "@/lib/quote-math";
import { fmtDate, PortalCard } from "@/components/portal/portal-ui";
import { QuoteSign } from "@/components/portal/quote-sign";
import { PageHeader } from "@/components/ui/page-header";
import { getQuote, isExpired, SIGN_WORDING } from "@/server/services/portal/quotes";
import { requirePortal } from "@/server/services/portal/scope";
import { taxRate } from "@/server/services/pricing";
import { FREQUENCY_LABEL } from "@/server/services/pricing-engine";

export const metadata = { title: "Quote" };

const FREQ: Record<string, string> = { ...FREQUENCY_LABEL, MONTHLY: "Monthly" };
const time = (min: number) =>
  new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, 0, 1, 0, min)),
  );

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const scope = await requirePortal();
  if (!scope.canQuotes) forbidden();
  const q = await getQuote(scope, (await params).id, { markViewed: true });
  if (!q) notFound();
  const open = ["SENT", "VIEWED"].includes(q.status) && !isExpired(q);
  const shown = open ? q.lines : q.lines.filter((l) => !l.isOptional || l.isSelected);
  const start = q.startDate
    ? `${fmtDate(new Date(`${q.startDate.toISOString().slice(0, 10)}T12:00:00Z`), { weekday: "long", month: "long", day: "numeric" })}${q.windowStartMinute != null ? `, arrival from ${time(q.windowStartMinute)}` : ""}`
    : null;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ label: "Quotes", href: "/account/quotes" }, { label: quoteLabel(q) }]}
        title={q.title}
        description={`${quoteLabel(q)} · ${FREQ[q.frequency] ?? "Custom"}${q.property ? ` · ${q.property.label ?? q.property.line1}` : ""}${q.expiresAt ? ` · valid until ${fmtDate(q.expiresAt, { month: "long", day: "numeric" })}` : ""}`}
        actions={
          <a
            href={`/account/quotes/${q.id}/pdf`}
            className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong px-4 font-semibold text-ink hover:bg-admin-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
          >
            <Download aria-hidden className="size-4" /> Download PDF
          </a>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <PortalCard title="Scope and price">
          {q.notes && <p className="mb-4 whitespace-pre-line text-ink-2">{q.notes}</p>}
          {start && (
            <p className="mb-4 text-ink-2">
              <span className="font-semibold text-ink">First visit:</span> {start}
            </p>
          )}
          <table className="w-full text-left text-[15px]">
            <thead className="text-xs tracking-[0.08em] text-ink-muted uppercase">
              <tr>
                <th scope="col" className="py-2">
                  Item
                </th>
                <th scope="col" className="text-right">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((l) => (
                <tr key={l.id}>
                  <td className="py-3">
                    {l.description}
                    {l.quantity > 1 ? ` × ${l.quantity}` : ""}
                    {l.isOptional && (
                      <span className="ml-2 rounded-pill bg-sun-tint px-2 py-0.5 text-xs font-semibold text-sun-ink">
                        Optional
                      </span>
                    )}
                  </td>
                  <td className="text-right tabular-nums">{formatCents(l.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!open && (
            <dl className="mt-4 ml-auto flex max-w-xs flex-col gap-1.5 text-[15px]">
              <div className="flex justify-between">
                <dt className="text-ink-2">Subtotal</dt>
                <dd>{formatCents(q.subtotalCents)}</dd>
              </div>
              {q.discountCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">Discount</dt>
                  <dd>{formatCents(-q.discountCents)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-2">HST</dt>
                <dd>{formatCents(q.taxCents)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 font-bold">
                <dt>Total</dt>
                <dd>{formatCents(q.totalCents)}</dd>
              </div>
            </dl>
          )}
          {q.terms && (
            <>
              <h3 className="mt-6 font-semibold text-ink">Terms</h3>
              <p className="mt-1 whitespace-pre-line text-ink-2">{q.terms}</p>
            </>
          )}
        </PortalCard>
        <PortalCard title={q.status === "ACCEPTED" ? "Signed" : "Accept this quote"}>
          {q.status === "ACCEPTED" ? (
            <div className="flex flex-col gap-3 text-ink-2">
              <p className="flex items-start gap-2">
                <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-green" />
                <span>
                  Signed by <strong className="text-ink">{q.signatureName}</strong> on{" "}
                  {q.signedAt
                    ? fmtDate(q.signedAt, {
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })
                    : ""}
                  .
                </span>
              </p>
              <Link href="/account/bookings" className="font-semibold text-green underline">
                See your booked visits
              </Link>
            </div>
          ) : open ? (
            <QuoteSign
              quoteId={q.id}
              wording={SIGN_WORDING}
              lines={q.lines.map((l) => ({
                id: l.id,
                description: l.description,
                quantity: l.quantity,
                unitPriceCents: l.unitPriceCents,
                isOptional: l.isOptional,
              }))}
              discount={{ discountCents: q.discountCents, discountBps: q.discountBps }}
              taxRateBps={await taxRate()}
            />
          ) : (
            <p className="text-ink-2">
              This quote {isExpired(q) ? "has expired" : `is ${q.status.toLowerCase()}`}. Contact us
              for an updated quote.
            </p>
          )}
        </PortalCard>
      </div>
    </div>
  );
}
