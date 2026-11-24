"use client";

import { formatCents } from "@/lib/money";
import { BOOKING_FREQUENCIES, type WizardState } from "@/lib/booking";
import type { QuoteSummary } from "@/server/actions/booking";
import { cn } from "@/lib/utils";

type Props = {
  state: WizardState;
  summary: QuoteSummary | null;
  error: string | null;
  loading: boolean;
  windowLabel: string | null;
  pricingPublished: boolean;
  cancellationHours: number;
  fallbackServiceName: string;
};

const hours = (min: number) => `${(Math.round((min / 60) * 10) / 10).toString()} hrs`;

/** Dark "Your clean" card (design: booking.png). Recalculated by quote() on every change. */
export function PriceSummary({
  state,
  summary,
  error,
  loading,
  windowLabel,
  pricingPublished,
  cancellationHours,
  fallbackServiceName,
}: Props) {
  const freq = BOOKING_FREQUENCIES.find(([k]) => k === state.freq)?.[1] ?? "One-time";
  const firstVisitDiffers =
    summary?.recurringTotalCents != null && summary.recurringTotalCents !== summary.totalCents;
  return (
    <aside
      aria-labelledby="summary-title"
      aria-busy={loading}
      className="rounded-card bg-ink p-7 text-on-ink lg:sticky lg:top-24"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold tracking-[0.08em] text-on-ink-muted uppercase">
          Your clean
        </p>
        {!pricingPublished && (
          <span className="rounded-pill bg-sun-tint px-2.5 py-1 text-xs font-semibold text-sun-ink">
            Sample pricing
          </span>
        )}
      </div>
      <h2 id="summary-title" className="mt-3 font-display text-[28px] leading-tight font-bold">
        {summary?.serviceName ?? fallbackServiceName}
      </h2>
      <dl className="mt-3 flex flex-col gap-1.5 text-[15px] text-on-ink-muted">
        <div>
          <dt className="sr-only">Home and plan</dt>
          <dd>
            {state.beds} bed · {state.baths} bath · {freq}
          </dd>
        </div>
        {windowLabel && (
          <div>
            <dt className="sr-only">Arrival window</dt>
            <dd>{windowLabel}</dd>
          </div>
        )}
        {summary && (
          <div>
            <dt className="sr-only">Estimated time</dt>
            <dd>
              Est. {hours(summary.durationMinutes)} with a team of {summary.teamSize}
            </dd>
          </div>
        )}
      </dl>

      <div className="my-5 h-px bg-ink-line" />
      {error ? (
        <p role="alert" className="text-[15px] text-sun">
          {error}
        </p>
      ) : !summary ? (
        <p className="text-[15px] text-on-ink-muted">Calculating your price…</p>
      ) : (
        <>
          <dl
            className={cn(
              "flex flex-col gap-2 text-[15px] transition-opacity",
              loading && "opacity-60",
            )}
          >
            {summary.rows.map((r) => (
              <div key={r.label} className="flex justify-between gap-4">
                <dt className="text-on-ink-muted">{r.label}</dt>
                <dd
                  className={cn(
                    "font-semibold tabular-nums",
                    r.amountCents < 0 ? "text-green-on-ink" : "text-on-ink",
                  )}
                >
                  {formatCents(r.amountCents)}
                </dd>
              </div>
            ))}
            <div className="flex justify-between gap-4">
              <dt className="text-on-ink-muted">HST {summary.taxRateBps / 100}%</dt>
              <dd className="font-semibold tabular-nums">{formatCents(summary.taxCents)}</dd>
            </div>
          </dl>
          <div className="my-5 h-px bg-ink-line" />
          <div className="flex items-end justify-between gap-4" aria-live="polite">
            <p className="font-semibold">
              {firstVisitDiffers
                ? "First visit"
                : state.freq === "ONE_TIME"
                  ? "Total"
                  : "Total per visit"}
            </p>
            <p className="font-display text-[40px] leading-none font-bold text-sun tabular-nums">
              {formatCents(summary.totalCents)}
            </p>
          </div>
          {firstVisitDiffers && (
            <p className="mt-2 text-right text-sm text-on-ink-muted">
              Then {formatCents(summary.recurringTotalCents!)} per visit
            </p>
          )}
          {summary.promo && !summary.promo.applied && summary.promo.message && (
            <p className="mt-3 text-sm text-sun">
              {summary.promo.code}: {summary.promo.message}
            </p>
          )}
        </>
      )}
      <p className="mt-5 rounded-option bg-ink-line/60 px-4 py-3 text-sm leading-relaxed text-on-ink-muted">
        Free changes up to {cancellationHours} hours before. 24-hour re-clean guarantee.
      </p>
    </aside>
  );
}
