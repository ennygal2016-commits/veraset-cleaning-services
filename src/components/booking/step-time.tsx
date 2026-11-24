"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import type { WizardState } from "@/lib/booking";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { OptionCard } from "@/components/ui/option-card";
import type { SlotDay } from "@/server/actions/booking";

import { SectionLabel, StepFooter, StepHeading } from "./step-shell";

type Props = {
  state: WizardState;
  update: (p: Partial<WizardState>) => void;
  days: SlotDay[] | null;
  loading: boolean;
  error: string | null;
  weekStart: string;
  setWeekStart: (ymd: string) => void;
  today: string;
  notice: string | null;
  onBack: () => void;
  onNext: () => void;
};

const dayFmt = (ymd: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", ...opts }).format(
    new Date(`${ymd}T12:00:00Z`),
  );
export const shiftYmd = (ymd: string, days: number) =>
  new Date(Date.parse(`${ymd}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function StepTime({
  state,
  update,
  days,
  loading,
  error,
  weekStart,
  setWeekStart,
  today,
  notice,
  onBack,
  onNext,
}: Props) {
  const selected = days?.find((d) => d.date === state.date) ?? null;
  // Default to the first day with openings once the strip loads.
  React.useEffect(() => {
    if (!days || selected) return;
    const first = days.find((d) => d.windows.length);
    if (first) update({ date: first.date });
  }, [days, selected, update]);

  return (
    <>
      <StepHeading title="Pick a day and arrival time">
        Your team arrives within a 2-hour window and texts when they&apos;re on the way.
      </StepHeading>
      {notice && (
        <p
          role="alert"
          className="mt-5 rounded-option bg-coral-tint px-4 py-3 font-medium text-coral"
        >
          {notice}
        </p>
      )}

      <div className="mt-7 flex items-center justify-between gap-3">
        <SectionLabel id="days-label">Day</SectionLabel>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label="Previous 7 days"
            disabled={weekStart <= today}
            onClick={() =>
              setWeekStart(shiftYmd(weekStart, -7) < today ? today : shiftYmd(weekStart, -7))
            }
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label="Next 7 days"
            onClick={() => setWeekStart(shiftYmd(weekStart, 7))}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div
        role="group"
        aria-labelledby="days-label"
        aria-busy={loading}
        className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-7"
      >
        {(
          days ??
          Array.from({ length: 7 }, (_, i) => ({ date: shiftYmd(weekStart, i), windows: [] }))
        ).map((d) => {
          const count = d.windows.length;
          const on = state.date === d.date;
          return (
            <button
              key={d.date}
              type="button"
              aria-pressed={on}
              disabled={!days || count === 0}
              onClick={() => update({ date: d.date, slot: "" })}
              className={cn(
                "flex min-h-[84px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-option border px-1 py-2 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:cursor-not-allowed disabled:opacity-50",
                on
                  ? "border-2 border-green bg-green-tint"
                  : "border-line-strong bg-surface hover:border-ink-muted",
              )}
            >
              <span className="text-xs font-semibold text-ink-muted uppercase">
                {dayFmt(d.date, { weekday: "short" })}
              </span>
              <span className="font-display text-xl font-bold text-ink">
                {dayFmt(d.date, { day: "numeric" })}
              </span>
              <span className={cn("text-xs", count ? "text-green-dark" : "text-ink-muted")}>
                {!days ? "…" : count ? `${count} time${count === 1 ? "" : "s"}` : "Full"}
              </span>
              <span className="sr-only">{dayFmt(d.date, { month: "long" })}</span>
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-4 font-medium text-coral">
          {error}
        </p>
      )}

      <fieldset className="mt-8">
        <legend>
          <SectionLabel>
            Arrival window
            {selected
              ? ` · ${dayFmt(selected.date, { weekday: "long", month: "long", day: "numeric" })}`
              : ""}
          </SectionLabel>
        </legend>
        {selected && selected.windows.length > 0 ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {selected.windows.map((w) => (
              <OptionCard
                key={w.start}
                title={w.label}
                selected={state.slot === w.start}
                onClick={() => update({ slot: w.start, date: selected.date })}
              />
            ))}
          </div>
        ) : (
          <p className="mt-3 text-ink-2">
            {loading || !days ? "Loading times…" : "No openings this week. Try the next 7 days."}
          </p>
        )}
      </fieldset>

      <StepFooter>
        <Button variant="ghost" size="lg" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" onClick={onNext} disabled={!state.slot}>
          Continue
        </Button>
      </StepFooter>
    </>
  );
}
