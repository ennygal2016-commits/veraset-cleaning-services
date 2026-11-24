"use client";

import * as React from "react";

import { BOOKING_STEPS, type WizardState } from "@/lib/booking";
import { ProgressSteps } from "@/components/ui/progress-steps";
import {
  checkPostalAction,
  quoteAction,
  slotsAction,
  type PostalResult,
} from "@/server/actions/booking";
import type { BookingCatalog } from "@/server/services/content/booking-catalog";

import { PriceSummary } from "./price-summary";
import { StepDetails } from "./step-details";
import { StepHome } from "./step-home";
import { StepPlan } from "./step-plan";
import { StepTime } from "./step-time";
import { quoteInputOf, useLatest, useWizard } from "./use-wizard";

const torontoToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
const windowLabelOf = (
  state: WizardState,
  days: { date: string; windows: { start: string; label: string }[] }[] | null,
) => {
  if (!state.slot) return null;
  const w = days?.flatMap((d) => d.windows).find((x) => x.start === state.slot);
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(state.slot));
  return w ? `${day}, ${w.label}` : day;
};

/** /book: four steps, state in the URL, live price from quote() on every change. */
export function BookingWizard({ catalog }: { catalog: BookingCatalog }) {
  const { state, update, goTo } = useWizard();
  const [postal, setPostal] = React.useState<PostalResult | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [slotNonce, setSlotNonce] = React.useState(0);
  const today = React.useMemo(torontoToday, []);
  const [weekStart, setWeekStart] = React.useState(() =>
    state.date && state.date >= today ? state.date : today,
  );

  // Re-check a postal code that arrived in the URL (hero form, refresh, reminder link).
  React.useEffect(() => {
    if (state.postal && !postal)
      void checkPostalAction(state.postal).then((r) => {
        setPostal(r);
        if (r.status !== "invalid" && r.postal !== state.postal) update({ postal: r.postal }); // "p3e2c5" → "P3E 2C5"
      });
  }, [state.postal, postal, update]);
  const inZone = postal?.status === "ok";
  const checking = Boolean(state.postal) && !postal;

  // Never show a later step without the earlier answers.
  const step = !inZone ? 1 : state.step >= 4 && !state.slot ? 3 : state.step;

  const quoteKey = JSON.stringify(quoteInputOf(state));
  const { value: quoted, loading: quoting } = useLatest(
    () => (inZone ? quoteAction(quoteInputOf(state)) : Promise.resolve(null)),
    [quoteKey, inZone],
  );
  const summary = quoted?.ok ? quoted : null;

  const slotKey = JSON.stringify({ ...quoteInputOf(state, false), promoCode: undefined });
  const { value: slotRes, loading: slotsLoading } = useLatest(
    () =>
      inZone && step >= 3
        ? slotsAction(quoteInputOf(state, false), weekStart)
        : Promise.resolve(null),
    [slotKey, inZone, step >= 3, weekStart, slotNonce],
    50,
  );
  const days = slotRes?.ok ? slotRes.days : null;

  // A previously chosen window that no longer fits (duration changed, or taken) is cleared.
  React.useEffect(() => {
    if (!days || !state.slot || !state.date) return;
    const day = days.find((d) => d.date === state.date);
    if (day && !day.windows.some((w) => w.start === state.slot)) update({ slot: "" });
  }, [days, state.slot, state.date, update]);

  const serviceName = catalog.services.find((s) => s.slug === state.service)?.name ?? "Your clean";
  const next = (s: WizardState["step"]) => () => {
    setNotice(null);
    goTo(s);
  };

  return (
    <div className="container-marketing pt-10 pb-[104px]">
      <ProgressSteps steps={[...BOOKING_STEPS]} current={step - 1} />
      <div className="mt-7 grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_376px]">
        <section
          aria-label={`Step ${step} of 4: ${BOOKING_STEPS[step - 1]}`}
          className="rounded-card border border-line bg-surface p-6 sm:p-9"
        >
          {checking && (
            <p className="py-16 text-center text-ink-2" role="status">
              Checking your area…
            </p>
          )}
          {!checking && step === 1 && (
            <StepHome
              state={state}
              catalog={catalog}
              update={update}
              postal={postal}
              setPostal={setPostal}
              onNext={next(2)}
            />
          )}
          {step === 2 && (
            <StepPlan
              state={state}
              catalog={catalog}
              update={update}
              onBack={next(1)}
              onNext={next(3)}
            />
          )}
          {step === 3 && (
            <StepTime
              state={state}
              update={update}
              days={days}
              loading={slotsLoading}
              error={slotRes && !slotRes.ok ? slotRes.error : null}
              weekStart={weekStart}
              setWeekStart={(d) => {
                setWeekStart(d);
                update({ date: "", slot: "" });
              }}
              today={today}
              notice={notice}
              onBack={next(2)}
              onNext={next(4)}
            />
          )}
          {step === 4 && (
            <StepDetails
              state={state}
              totalCents={summary?.totalCents ?? null}
              onBack={next(3)}
              onSlotTaken={(message) => {
                setNotice(message);
                setSlotNonce((n) => n + 1); // reload the strip
                update({ slot: "", step: 3 }, { push: true });
              }}
            />
          )}
        </section>
        {inZone && (
          <PriceSummary
            state={state}
            summary={summary}
            error={quoted && !quoted.ok ? quoted.error : null}
            loading={quoting}
            windowLabel={windowLabelOf(state, days)}
            pricingPublished={catalog.pricingPublished}
            cancellationHours={catalog.cancellationHours}
            fallbackServiceName={serviceName}
          />
        )}
      </div>
    </div>
  );
}
