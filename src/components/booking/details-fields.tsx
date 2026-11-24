"use client";

import Link from "next/link";
import type { UseFormReturn } from "react-hook-form";

import { ENTRY_METHODS } from "@/lib/booking";
import type { BookingDetails } from "@/lib/validation/booking";
import { CheckboxField, NativeSelect } from "@/components/marketing/forms/controls";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { AddressAutocomplete } from "./address-autocomplete";
import { SectionLabel } from "./step-shell";

type Props = {
  form: UseFormReturn<BookingDetails>;
  postal: string;
  onEmailBlur: (email: string) => void;
  onPickedPostal: (postal?: string) => void;
};

const NEEDS_CODE = new Set(["DOOR_CODE", "LOCKBOX", "KEY", "CONCIERGE"]);

/** Contact, address and access fields (access details are encrypted at rest). */
export function DetailsFields({ form, postal, onEmailBlur, onPickedPostal }: Props) {
  const { register, formState, watch, setValue } = form;
  const e = formState.errors;
  const entry = watch("entryMethod");
  const emailReg = register("email");

  return (
    <>
      <fieldset className="mt-7 grid gap-4 sm:grid-cols-2">
        <legend className="sr-only">Contact</legend>
        <FormField id="firstName" label="First name" error={e.firstName?.message}>
          <Input autoComplete="given-name" {...register("firstName")} />
        </FormField>
        <FormField id="lastName" label="Last name" error={e.lastName?.message}>
          <Input autoComplete="family-name" {...register("lastName")} />
        </FormField>
        <FormField id="email" label="Email" error={e.email?.message}>
          <Input
            type="email"
            autoComplete="email"
            {...emailReg}
            onBlur={(ev) => {
              void emailReg.onBlur(ev);
              if (!formState.errors.email) onEmailBlur(ev.target.value.trim());
            }}
          />
        </FormField>
        <FormField id="phone" label="Mobile phone" error={e.phone?.message}>
          <Input type="tel" autoComplete="tel-national" inputMode="tel" {...register("phone")} />
        </FormField>
      </fieldset>

      <fieldset className="mt-8 grid gap-4 sm:grid-cols-[2fr_1fr]">
        <legend>
          <SectionLabel>Address · {postal}</SectionLabel>
        </legend>
        <FormField
          id="line1"
          label="Street address"
          error={e.line1?.message}
          className="mt-3 sm:col-span-2"
        >
          <AddressAutocomplete
            {...register("line1")}
            onPick={(a) => {
              setValue("line1", a.line1, { shouldValidate: true });
              if (a.line2) setValue("line2", a.line2);
              if (a.city) setValue("city", a.city, { shouldValidate: true });
              onPickedPostal(a.postalCode);
            }}
          />
        </FormField>
        <FormField id="line2" label="Unit / suite (optional)" error={e.line2?.message}>
          <Input autoComplete="address-line2" {...register("line2")} />
        </FormField>
        <FormField id="city" label="City" error={e.city?.message}>
          <Input autoComplete="address-level2" {...register("city")} />
        </FormField>
      </fieldset>

      <fieldset className="mt-8 grid gap-4 sm:grid-cols-2">
        <legend>
          <SectionLabel>Getting in</SectionLabel>
        </legend>
        <FormField
          id="entryMethod"
          label="How will the team get in?"
          error={e.entryMethod?.message}
          className="mt-3 sm:col-span-2"
        >
          <NativeSelect {...register("entryMethod")}>
            {ENTRY_METHODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {NEEDS_CODE.has(entry) && (
          <FormField
            id="accessCode"
            label="Code or key location"
            hint="Encrypted and shown to your team only on the day."
            error={e.accessCode?.message}
          >
            <Input autoComplete="off" {...register("accessCode")} />
          </FormField>
        )}
        {entry !== "HOME" && (
          <FormField id="alarmCode" label="Alarm code (optional)" error={e.alarmCode?.message}>
            <Input autoComplete="off" {...register("alarmCode")} />
          </FormField>
        )}
        {entry !== "HOME" && (
          <FormField
            id="accessNotes"
            label="Access notes (optional)"
            error={e.accessNotes?.message}
            className="sm:col-span-2"
          >
            <Textarea rows={2} {...register("accessNotes")} />
          </FormField>
        )}
        <FormField
          id="instructions"
          label="Anything we should know? (optional)"
          hint="Parking, priorities, rooms to skip."
          error={e.instructions?.message}
          className="sm:col-span-2"
        >
          <Textarea rows={3} {...register("instructions")} />
        </FormField>
      </fieldset>

      <div className="mt-6 flex flex-col">
        <CheckboxField
          id="smsOptIn"
          label="Text me booking confirmations and reminders."
          {...register("smsOptIn")}
          value={undefined}
        />
        <CheckboxField
          id="marketingOptIn"
          label="Email me occasional offers and cleaning tips. Unsubscribe anytime."
          {...register("marketingOptIn")}
          value={undefined}
        />
        <CheckboxField
          id="agreeTerms"
          error={e.agreeTerms?.message}
          label={
            <>
              I agree to the{" "}
              <Link href="/terms" target="_blank" className="font-semibold text-green underline">
                booking terms
              </Link>
              , cancellation policy and{" "}
              <Link href="/privacy" target="_blank" className="font-semibold text-green underline">
                privacy policy
              </Link>
              .
            </>
          }
          {...register("agreeTerms")}
          value={undefined}
        />
      </div>
    </>
  );
}
