import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardCheck, Star } from "lucide-react";

import { formatCents } from "@/lib/money";
import { BookingActions } from "@/components/portal/booking-actions";
import { fmtDate, PortalCard, TeamAvatars } from "@/components/portal/portal-ui";
import { RatingForm } from "@/components/portal/rating-form";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { signedReadUrl } from "@/server/integrations/storage";
import { bookAgainHref, changeQuote } from "@/server/services/portal/bookings";
import { db } from "@/server/db";
import { googleReviewLink } from "@/server/services/marketing/reviews";
import { REPORTABLE } from "@/server/services/portal/reports";
import { requirePortal, ticketWhere } from "@/server/services/portal/scope";
import { FREQUENCY_LABEL } from "@/server/services/pricing-engine";
import { formatWindow } from "@/server/services/pricing-time";

export const metadata = { title: "Booking" };

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const scope = await requirePortal();
  const q = await changeQuote(scope, (await params).id);
  if (!q) notFound();
  const job = q.job;
  const done = (REPORTABLE as readonly string[]).includes(job.status);
  const team = await Promise.all(
    job.assignments.map(async (a) => ({
      name: a.staff.preferredName ?? a.staff.firstName,
      photoUrl: a.staff.photoKey ? await signedReadUrl(a.staff.photoKey, 600) : null,
    })),
  );
  const [reclean, reviewUrl] =
    done && job.rating
      ? await Promise.all([
          db.ticket.findFirst({
            where: ticketWhere(scope, { jobId: job.id, channel: "RATING" }),
            select: { id: true, number: true, status: true },
          }),
          job.rating === 5 ? googleReviewLink() : null,
        ])
      : [null, null];
  const freq = job.plan
    ? (FREQUENCY_LABEL[job.plan.frequency as keyof typeof FREQUENCY_LABEL] ?? "Plan")
    : "One-time";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[
          { label: "Bookings", href: "/account/bookings" },
          { label: `J-${job.number}` },
        ]}
        title={fmtDate(job.windowStart, { weekday: "long", month: "long", day: "numeric" })}
        description={`${formatWindow(job.windowStart, job.windowEnd)} arrival · ${job.service.name} · ${freq}`}
        actions={<StatusChip kind="job" status={job.status.toLowerCase() as "confirmed"} />}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-6">
          <PortalCard title="Visit details">
            <dl className="grid gap-4 text-[15px] sm:grid-cols-2">
              <div>
                <dt className="text-ink-muted">Address</dt>
                <dd className="font-semibold text-ink">
                  {[job.property.line1, job.property.line2, job.property.city]
                    .filter(Boolean)
                    .join(", ")}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Home</dt>
                <dd className="font-semibold text-ink">
                  {job.bedrooms ?? "–"} bed · {job.bathrooms ?? "–"} bath
                  {job.hasPets ? " · pets" : ""}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Extras</dt>
                <dd className="font-semibold text-ink">
                  {job.addOns.map((a) => a.addOn.name).join(", ") || "None"}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Team</dt>
                <dd className="text-ink">
                  {team.length ? (
                    <TeamAvatars team={team} />
                  ) : (
                    <span className="font-semibold">Confirmed the day before</span>
                  )}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-ink-muted">Notes for your team</dt>
                <dd className="whitespace-pre-line text-ink">{job.instructions ?? "None"}</dd>
              </div>
            </dl>
            {!done && job.status !== "CANCELLED" && (
              <div className="mt-6 border-t border-line pt-5">
                <BookingActions
                  jobId={job.id}
                  onPlan={Boolean(job.plan)}
                  changeable={q.allowed}
                  notes={job.instructions}
                />
                {q.allowed && (
                  <p className="mt-3 text-sm text-ink-muted">
                    {q.insideWindow
                      ? "Changes now carry a late-change fee."
                      : `Free changes until ${fmtDate(q.freeUntil, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.`}
                  </p>
                )}
              </div>
            )}
          </PortalCard>

          {done && (
            <PortalCard title="Rate this clean" icon={Star} id="rate">
              {job.rating ? (
                <div className="flex flex-col gap-3">
                  <p className="text-ink-2">
                    You rated this clean {job.rating} out of 5
                    {job.ratingTags.length ? ` — ${job.ratingTags.join(", ")}` : ""}. Thank you!
                  </p>
                  {reclean && (
                    <p className="text-ink-2">
                      Re-clean request{" "}
                      <Link
                        href={`/account/support/${reclean.id}`}
                        className="font-semibold text-green underline"
                      >
                        T-{reclean.number}
                      </Link>{" "}
                      is {reclean.status.toLowerCase().replace("_", " ")}.
                    </p>
                  )}
                  {job.rating === 5 && reviewUrl && (
                    <Button asChild variant="secondary" className="self-start">
                      <a href={reviewUrl} target="_blank" rel="noopener noreferrer">
                        Leave a Google review
                      </a>
                    </Button>
                  )}
                </div>
              ) : (
                <RatingForm jobId={job.id} canTip={scope.canBilling} />
              )}
            </PortalCard>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <PortalCard title="Price">
            <dl className="flex flex-col gap-2 text-[15px]">
              <div className="flex justify-between">
                <dt className="text-ink-2">Subtotal</dt>
                <dd>{formatCents(job.subtotalCents + job.surchargeCents)}</dd>
              </div>
              {job.discountCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-2">Discounts</dt>
                  <dd>{formatCents(-job.discountCents)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-2">HST</dt>
                <dd>{formatCents(job.taxCents)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 font-bold text-ink">
                <dt>Total</dt>
                <dd>{formatCents(job.totalCents)}</dd>
              </div>
              {job.cancellationFeeCents > 0 && (
                <div className="flex justify-between font-semibold text-coral">
                  <dt>Late-change fee</dt>
                  <dd>{formatCents(job.cancellationFeeCents)}</dd>
                </div>
              )}
              {job.tipCents > 0 && (
                <div className="flex justify-between text-ink-2">
                  <dt>Tip</dt>
                  <dd>{formatCents(job.tipCents)}</dd>
                </div>
              )}
            </dl>
          </PortalCard>
          {done && (
            <Button asChild size="lg">
              <Link href={`/account/bookings/${job.id}/report`}>
                <ClipboardCheck /> View job report
              </Link>
            </Button>
          )}
          <Button asChild size="lg" variant="secondary">
            <Link href={bookAgainHref(job)}>Book again</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href={`/account/support/new?job=${job.id}`}>Report a problem</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
