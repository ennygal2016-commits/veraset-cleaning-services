"use client";

import * as React from "react";

import { HOME_TYPES, MAX_BATHS, MAX_BEDS, SIZE_BANDS, type WizardState } from "@/lib/booking";
import { NativeSelect } from "@/components/marketing/forms/controls";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { OptionCard } from "@/components/ui/option-card";
import { Stepper } from "@/components/ui/stepper";
import { checkPostalAction, type PostalResult } from "@/server/actions/booking";
import type { BookingCatalog } from "@/server/services/content/booking-catalog";

import { StepFooter, StepHeading } from "./step-shell";
import { WaitlistForm } from "./waitlist-form";

type Props = {
  state: WizardState;
  catalog: BookingCatalog;
  update: (p: Partial<WizardState>) => void;
  postal: PostalResult | null;
  setPostal: (p: PostalResult | null) => void;
  onNext: () => void;
};

export function StepHome({ state, catalog, update, postal, setPostal, onNext }: Props) {
  const [editing, setEditing] = React.useState(!state.postal);
  const inZone = postal?.status === "ok";

  if (editing || !postal || postal.status !== "ok") {
    return (
      <PostalGate
        initial={state.postal}
        result={postal}
        serviceSlug={state.service}
        onResult={(r) => {
          setPostal(r);
          if (r.status !== "invalid") update({ postal: r.postal, slot: "", date: "" });
          if (r.status === "ok") setEditing(false);
        }}
      />
    );
  }

  return (
    <>
      <StepHeading title="Tell us about your home">
        Postal code <strong className="font-semibold text-ink">{postal.postal}</strong> is in our{" "}
        {postal.zoneName} zone.{" "}
        <button
          type="button"
          className="cursor-pointer font-medium text-green underline underline-offset-2"
          onClick={() => setEditing(true)}
        >
          Change<span className="sr-only"> postal code</span>
        </button>
      </StepHeading>

      <fieldset className="mt-7">
        <legend className="text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
          Service
        </legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {catalog.services.map((s) => (
            <OptionCard
              key={s.slug}
              title={s.name}
              description={s.short}
              selected={state.service === s.slug}
              onClick={() => {
                const allowed = new Set(s.addOns.map((a) => a.slug));
                update({ service: s.slug, addons: state.addons.filter((a) => allowed.has(a)) });
              }}
            />
          ))}
        </div>
      </fieldset>

      <div className="mt-7 grid gap-4 sm:grid-cols-2">
        <Stepper
          label="Bedrooms"
          value={state.beds}
          min={0}
          max={MAX_BEDS}
          onChange={(v) => update({ beds: v })}
        />
        <Stepper
          label="Bathrooms"
          value={state.baths}
          min={1}
          max={MAX_BATHS}
          onChange={(v) => update({ baths: v })}
        />
      </div>

      <div className="mt-7 grid gap-4 sm:grid-cols-2">
        <FormField id="home-type" label="Home type">
          <NativeSelect
            value={state.type}
            onChange={(e) => update({ type: e.target.value as WizardState["type"] })}
            className="font-semibold"
          >
            {HOME_TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="home-size" label="Approx. size">
          <NativeSelect
            value={state.size}
            onChange={(e) => update({ size: e.target.value as WizardState["size"] })}
            className="font-semibold"
          >
            {SIZE_BANDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>

      <StepFooter>
        <Button size="lg" onClick={onNext} disabled={!inZone}>
          Continue
        </Button>
      </StepFooter>
    </>
  );
}

function PostalGate({
  initial,
  result,
  serviceSlug,
  onResult,
}: {
  initial: string;
  result: PostalResult | null;
  serviceSlug: string;
  onResult: (r: PostalResult) => void;
}) {
  const [value, setValue] = React.useState(initial);
  const [pending, start] = React.useTransition();
  const invalid = result?.status === "invalid";
  const check = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => onResult(await checkPostalAction(value)));
  };
  return (
    <>
      <StepHeading title="Where's the clean?">
        Enter your postal code to see prices and times in your area.
      </StepHeading>
      <form onSubmit={check} className="mt-7 flex max-w-md flex-col gap-4 sm:flex-row sm:items-end">
        <FormField
          id="postal"
          label="Postal code"
          error={invalid ? "Enter a valid postal code, e.g. P3E 2C5" : undefined}
          className="flex-1"
        >
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="postal-code"
            placeholder="P3E 2C5"
            maxLength={7}
            required
          />
        </FormField>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Checking…" : "Check my area"}
        </Button>
      </form>
      {result?.status === "outside" && (
        <div className="mt-8 rounded-option border border-line bg-ground p-6" role="status">
          <h3 className="font-display text-xl font-bold text-ink">
            We don&apos;t serve {result.postal} yet
          </h3>
          <p className="mt-2 text-ink-2">
            We&apos;re expanding across Greater Sudbury. Join the waitlist and we&apos;ll email you
            when we arrive.
          </p>
          <WaitlistForm postalCode={result.postal} serviceSlug={serviceSlug} />
        </div>
      )}
    </>
  );
}
