import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarPlus, CheckCircle2, Clock } from "lucide-react";

import { formatCents } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { db } from "@/server/db";
import { finalizeBooking } from "@/server/services/booking-finalize";
import { FREQUENCY_LABEL } from "@/server/services/pricing-engine";
import { formatWindow, TZ } from "@/server/services/pricing-time";

export const metadata: Metadata = {
  title: "Booking confirmed",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ job?: string; k?: string }> };

async function load(jobId: string, key: string) {
  return db.job.findFirst({
    where: { id: jobId, bookingKey: key, deletedAt: null },
    include: {
      service: { select: { name: true } },
      property: { select: { line1: true, line2: true, city: true, postalCode: true } },
      client: { select: { email: true } },
      plan: { select: { priceCents: true } },
    },
  });
}

/** The booking key from the wizard URL is the bearer secret for this page (no login yet). */
export default async function ConfirmationPage({ searchParams }: Props) {
  const { job: jobId, k } = await searchParams;
  if (!jobId || !k || !/^[0-9a-f-]{36}$/i.test(jobId)) notFound();
  let job = await load(jobId, k);
  if (!job) notFound();
  if (job.status === "REQUESTED") {
    // Returning from a redirect-based card check (e.g. 3-D Secure): finalize here too (idempotent).
    await finalizeBooking(job.id, { actor: null }).catch(() => undefined);
    job = (await load(jobId, k))!;
  }

  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(job.windowStart);
  const freq = FREQUENCY_LABEL[job.frequency as keyof typeof FREQUENCY_LABEL] ?? "One-time";
  const confirmed = job.status !== "REQUESTED" && job.status !== "CANCELLED";
  const icsHref = `/book/confirmation/ics?job=${job.id}&k=${encodeURIComponent(k)}`;

  return (
    <div className="container-marketing pt-14 pb-[104px]">
      <div className="mx-auto max-w-2xl rounded-card border border-line bg-surface p-8 sm:p-10">
        {confirmed ? (
          <CheckCircle2 aria-hidden className="size-12 text-green" />
        ) : (
          <Clock aria-hidden className="size-12 text-sun-ink" />
        )}
        <h1 className="mt-4 font-display text-[34px] leading-tight font-bold text-ink">
          {job.status === "CANCELLED"
            ? "This booking was cancelled"
            : confirmed
              ? "You're booked!"
              : "Confirming your card…"}
        </h1>
        <p className="mt-3 text-lg text-ink-2">
          {confirmed ? (
            <>
              Booking <strong className="text-ink">J-{job.number}</strong>. We&apos;ve emailed your
              confirmation{job.client.email ? ` to ${job.client.email}` : ""}, with a calendar
              invite and a link to sign in.
            </>
          ) : job.status === "CANCELLED" ? (
            "The card wasn't confirmed in time, so the slot was released. Please book again."
          ) : (
            "Your bank is still confirming the card. Refresh this page in a minute — we'll also email you once it's done."
          )}
        </p>

        <dl className="mt-8 grid gap-4 rounded-option bg-ground p-6 text-[15px] sm:grid-cols-2">
          <Item label="Service">
            {job.service.name} · {freq}
          </Item>
          <Item label="Arrival window">
            {day}, {formatWindow(job.windowStart, job.windowEnd)}
          </Item>
          <Item label="Address">
            {[
              job.property.line1,
              job.property.line2,
              `${job.property.city} ${job.property.postalCode}`,
            ]
              .filter(Boolean)
              .join(", ")}
          </Item>
          <Item label="Team">
            {job.teamSize} cleaner{job.teamSize === 1 ? "" : "s"}, about{" "}
            {(job.estimatedMinutes / 60).toFixed(1).replace(/\.0$/, "")} hours
          </Item>
          <Item label={job.plan ? "This visit" : "Total"}>
            {formatCents(job.totalCents)} incl. HST
          </Item>
          {job.plan && (
            <Item label="Following visits">{formatCents(job.plan.priceCents)} each</Item>
          )}
        </dl>

        {confirmed && (
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/account">Manage my booking</Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <a href={icsHref} download>
                <CalendarPlus aria-hidden className="size-5" /> Add to calendar
              </a>
            </Button>
          </div>
        )}
        <p className="mt-6 text-sm text-ink-muted">
          Your card is charged after the clean. Free changes up to 48 hours before your window.
        </p>
      </div>
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">{label}</dt>
      <dd className="mt-1 font-medium text-ink">{children}</dd>
    </div>
  );
}
