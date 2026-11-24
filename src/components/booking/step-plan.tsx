"use client";

import * as React from "react";
import { Check, PawPrint, Plus } from "lucide-react";

import { BOOKING_FREQUENCIES, type WizardState } from "@/lib/booking";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { OptionCard } from "@/components/ui/option-card";
import type { BookingCatalog } from "@/server/services/content/booking-catalog";

import { SectionLabel, StepFooter, StepHeading } from "./step-shell";

const DIRT = [
  [1, "Regular upkeep", "Cleaned in the last month"],
  [2, "Needs extra attention", "1–3 months since a clean"],
  [3, "Heavy build-up", "3+ months, or after a party"],
] as const;

type Props = {
  state: WizardState;
  catalog: BookingCatalog;
  update: (p: Partial<WizardState>) => void;
  onBack: () => void;
  onNext: () => void;
};

export function StepPlan({ state, catalog, update, onBack, onNext }: Props) {
  const service = catalog.services.find((s) => s.slug === state.service);
  const [promo, setPromo] = React.useState(state.promo);
  const toggleAddOn = (slug: string) =>
    update({
      addons: state.addons.includes(slug)
        ? state.addons.filter((a) => a !== slug)
        : [...state.addons, slug],
    });

  return (
    <>
      <StepHeading title="Choose your plan">
        Regular plans save on every visit. Pause, skip or cancel anytime.
      </StepHeading>

      <fieldset className="mt-7">
        <legend>
          <SectionLabel>How often</SectionLabel>
        </legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {BOOKING_FREQUENCIES.map(([value, label, hint]) => {
            const bps = catalog.discounts[value] ?? 0;
            return (
              <OptionCard
                key={value}
                title={label}
                description={hint}
                meta={bps ? `Save ${Math.round(bps / 100)}%` : undefined}
                selected={state.freq === value}
                onClick={() => update({ freq: value })}
              />
            );
          })}
        </div>
      </fieldset>

      {service && service.addOns.length > 0 && (
        <fieldset className="mt-8">
          <legend>
            <SectionLabel>Extras</SectionLabel>
          </legend>
          <ul className="mt-3 flex flex-wrap gap-2.5">
            {service.addOns.map((a) => {
              const on = state.addons.includes(a.slug);
              return (
                <li key={a.slug}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleAddOn(a.slug)}
                    className={cn(
                      "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-pill border px-4 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
                      on
                        ? "border-green bg-green-tint text-green-dark"
                        : "border-line-strong bg-surface text-ink hover:border-ink-muted",
                    )}
                  >
                    {on ? (
                      <Check aria-hidden className="size-4" />
                    ) : (
                      <Plus aria-hidden className="size-4" />
                    )}
                    {a.name}
                    <span className="text-ink-muted">+{formatCents(a.priceCents)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      <fieldset className="mt-8">
        <legend>
          <SectionLabel>Your home right now</SectionLabel>
        </legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {DIRT.map(([level, title, hint]) => (
            <OptionCard
              key={level}
              title={title}
              description={hint}
              selected={state.dirt === level}
              onClick={() => update({ dirt: level })}
            />
          ))}
        </div>
        <div className="mt-3 max-w-sm">
          <OptionCard
            icon={PawPrint}
            title="Pets at home"
            description="We'll bring extra lint rollers"
            selected={state.pets}
            onClick={() => update({ pets: !state.pets })}
          />
        </div>
      </fieldset>

      <form
        className="mt-8 flex max-w-md items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          update({ promo: promo.trim().toUpperCase() });
        }}
      >
        <FormField id="promo" label="Promo code" className="flex-1">
          <Input
            value={promo}
            onChange={(e) => setPromo(e.target.value)}
            autoComplete="off"
            maxLength={40}
          />
        </FormField>
        <Button type="submit" variant="secondary" size="lg">
          Apply
        </Button>
      </form>

      <StepFooter>
        <Button variant="ghost" size="lg" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" onClick={onNext}>
          Continue
        </Button>
      </StepFooter>
    </>
  );
}
