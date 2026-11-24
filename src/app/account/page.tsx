import Link from "next/link";
import { CalendarDays, CreditCard, Gift, LifeBuoy, Repeat, Star } from "lucide-react";

import { formatCents } from "@/lib/money";
import { BookingActions } from "@/components/portal/booking-actions";
import { CopyLink } from "@/components/portal/copy-link";
import { PlanActions } from "@/components/portal/plan-actions";
import { PortalCard, TeamAvatars } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/ui/status-chip";
import { db } from "@/server/db";
import { getDashboard } from "@/server/services/portal/dashboard";
import { requirePortal } from "@/server/services/portal/scope";
import { FREQUENCY_LABEL } from "@/server/services/pricing-engine";
import { formatWindow } from "@/server/services/pricing-time";

export const metadata = { title: "Home" };

const TZ = "America/Toronto";
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, ...o }).format(d);
const freqLabel = (f: string) => FREQUENCY_LABEL[f as keyof typeof FREQUENCY_LABEL] ?? "One-time";

function greeting(now: Date) {
  const h = Number(fmt(now, { hour: "numeric", hourCycle: "h23" }));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default async function AccountHome() {
  const scope = await requirePortal();
  const d = await getDashboard(scope);
  const contact = await db.contact.findUniqueOrThrow({
    where: { id: scope.contactId },
    select: { firstName: true },
  });
  const next = d.next;

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="font-display text-[34px] leading-tight font-bold text-ink">
          {greeting(new Date())}, {contact.firstName}
        </h1>
        <p className="mt-1 text-ink-2">
          {next
            ? `Your next clean is ${fmt(next.windowStart, { weekday: "long" })}.`
            : "Nothing booked right now."}
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-6">
          {next ? (
            <section aria-labelledby="next-clean" className="rounded-card bg-ink p-7 text-on-ink">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-semibold tracking-[0.08em] text-on-ink-muted uppercase">
                  Next clean
                </p>
                <StatusChip kind="job" status={next.status.toLowerCase() as "confirmed"} />
              </div>
              <h2 id="next-clean" className="mt-3 font-display text-[30px] leading-tight font-bold">
                {fmt(next.windowStart, { weekday: "long", month: "long", day: "numeric" })}
              </h2>
              <p className="mt-1 text-lg text-sun">
                {formatWindow(next.windowStart, next.windowEnd)} arrival
              </p>
              <dl className="mt-5 grid gap-3 text-[15px] sm:grid-cols-2">
                <div>
                  <dt className="text-on-ink-muted">Service</dt>
                  <dd className="font-semibold">
                    {next.service.name} · {next.plan ? freqLabel(next.plan.frequency) : "One-time"}
                  </dd>
                </div>
                <div>
                  <dt className="text-on-ink-muted">Address</dt>
                  <dd className="font-semibold">
                    {[next.property.line1, next.property.line2].filter(Boolean).join(", ")}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-on-ink-muted">Your team</dt>
                  <dd className="mt-1">
                    {d.team.length ? (
                      <TeamAvatars team={d.team} dark />
                    ) : (
                      <span className="text-on-ink-muted">
                        We&apos;ll confirm your team the day before.
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
              <div className="mt-6">
                <BookingActions
                  jobId={next.id}
                  onPlan={Boolean(next.plan)}
                  changeable={Boolean(d.nextTerms?.allowed)}
                  notes={next.instructions}
                  tone="dark"
                />
              </div>
              <Link
                href={`/account/bookings/${next.id}`}
                className="mt-4 inline-block text-sm font-medium text-on-ink underline underline-offset-4"
              >
                View booking details
              </Link>
            </section>
          ) : (
            <PortalCard title="No upcoming cleans" icon={CalendarDays}>
              <p className="text-ink-2">Book in about a minute — we&apos;ll remember your home.</p>
              <Button asChild className="mt-4">
                <Link href="/book">Book a clean</Link>
              </Button>
            </PortalCard>
          )}

          <PortalCard
            title="Recent cleans"
            icon={Star}
            action={
              <Link href="/account/bookings?tab=past" className="text-sm font-semibold text-green">
                All bookings
              </Link>
            }
          >
            {d.recent.length ? (
              <ul className="divide-y divide-line">
                {d.recent.map((j) => (
                  <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <Link
                      href={`/account/bookings/${j.id}`}
                      className="font-medium text-ink hover:underline"
                    >
                      {fmt(j.windowStart, { weekday: "short", month: "short", day: "numeric" })} ·{" "}
                      {j.service.name}
                    </Link>
                    <span className="flex items-center gap-3">
                      {j.rating ? (
                        <span className="inline-flex items-center gap-1 rounded-pill bg-sun-tint px-2.5 py-1 text-sm font-semibold text-sun-ink">
                          <Star aria-hidden className="size-3.5 fill-current" /> {j.rating}
                          <span className="sr-only"> out of 5</span>
                        </span>
                      ) : (
                        <Link
                          href={`/account/bookings/${j.id}#rate`}
                          className="rounded-pill bg-green-tint px-2.5 py-1 text-sm font-semibold text-green-dark"
                        >
                          Rate this clean
                        </Link>
                      )}
                      <span className="font-semibold text-ink tabular-nums">
                        {formatCents(j.totalCents)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-2">Your completed cleans and photo reports will show here.</p>
            )}
          </PortalCard>
        </div>

        <div className="flex flex-col gap-6">
          {d.billing && (
            <PortalCard
              title="Balance"
              icon={CreditCard}
              action={
                <Link href="/account/invoices" className="text-sm font-semibold text-green">
                  Invoices
                </Link>
              }
            >
              <p className="font-display text-[32px] font-bold text-ink">
                {formatCents(d.billing.dueCents)}
              </p>
              <p className={d.billing.overdue ? "font-semibold text-coral" : "text-ink-2"}>
                {d.billing.dueCents
                  ? d.billing.overdue
                    ? "Overdue — please pay now"
                    : `${d.billing.openCount} open invoice${d.billing.openCount === 1 ? "" : "s"}`
                  : "You're all paid up."}
              </p>
              <dl className="mt-4 flex flex-col gap-1 text-[15px]">
                <div className="flex justify-between">
                  <dt className="text-ink-2">Auto-pay</dt>
                  <dd className="font-semibold">{d.billing.autoPay ? "On" : "Off"}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-2">Card</dt>
                  <dd className="font-semibold">
                    {d.billing.card ? (
                      <>
                        <span className="capitalize">{d.billing.card.brand}</span> ····{" "}
                        {d.billing.card.last4}
                      </>
                    ) : (
                      "None saved"
                    )}
                  </dd>
                </div>
                {d.billing.creditCents > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-ink-2">Account credit</dt>
                    <dd className="font-semibold">{formatCents(d.billing.creditCents)}</dd>
                  </div>
                )}
              </dl>
            </PortalCard>
          )}

          {d.plans.map((p) => (
            <PortalCard key={p.id} title="Your plan" icon={Repeat}>
              <p className="font-semibold text-ink">
                {p.service.name} · {freqLabel(p.frequency)}
              </p>
              <p className="text-ink-2">
                {formatCents(p.priceCents)} per visit · {p.property.label ?? p.property.line1}
              </p>
              {p.status === "PAUSED" && p.pausedUntil && (
                <p className="mt-1 font-semibold text-sun-ink">
                  Paused until{" "}
                  {fmt(p.pausedUntil, { month: "long", day: "numeric", timeZone: "UTC" })}
                </p>
              )}
              <div className="mt-4">
                <PlanActions planId={p.id} status={p.status} frequency={p.frequency} />
              </div>
            </PortalCard>
          ))}

          <PortalCard
            title="Open requests"
            icon={LifeBuoy}
            action={
              <Link href="/account/support" className="text-sm font-semibold text-green">
                Support
              </Link>
            }
          >
            {d.openTickets.length ? (
              <ul className="flex flex-col gap-2">
                {d.openTickets.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3">
                    <Link
                      href={`/account/support/${t.id}`}
                      className="truncate font-medium text-ink hover:underline"
                    >
                      T-{t.number} · {t.subject}
                    </Link>
                    <StatusChip kind="ticket" status={t.status.toLowerCase() as "open"} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-2">
                No open requests.{" "}
                <Link href="/account/support/new" className="font-semibold text-green underline">
                  Ask for help
                </Link>
              </p>
            )}
          </PortalCard>

          {d.referral && (
            <PortalCard
              title={
                d.referral.rewardCents
                  ? `Give ${formatCents(d.referral.rewardCents)}, get ${formatCents(d.referral.rewardCents)}`
                  : "Refer a friend"
              }
              icon={Gift}
            >
              <p className="mb-3 text-ink-2">
                Share your link. When a friend books their first clean
                {d.referral.rewardCents
                  ? `, you both get ${formatCents(d.referral.rewardCents)} credit`
                  : ", you both get credit"}
                .
                {d.referral.rewarded > 0 &&
                  ` ${d.referral.rewarded} friend${d.referral.rewarded === 1 ? " has" : "s have"} booked so far.`}
              </p>
              <CopyLink url={d.referral.url} />
            </PortalCard>
          )}
        </div>
      </div>
    </div>
  );
}
