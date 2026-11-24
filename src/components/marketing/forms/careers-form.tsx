"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";

import { useHydrated } from "@/lib/use-hydrated";
import {
  applicationSchema,
  AVAILABILITY,
  type ApplicationInput,
} from "@/lib/validation/public-forms";
import { applyAction } from "@/server/actions/public-forms";
import { Button } from "@/components/ui/button";
import { FormField, FormMessage } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { CheckboxField, Honeypot, NativeSelect, SuccessPanel, Turnstile } from "./controls";

export function CareersForm({ roles }: { roles: string[] }) {
  const hydrated = useHydrated();
  const formRef = React.useRef<HTMLFormElement>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [resumeError, setResumeError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  const form = useForm<ApplicationInput>({
    resolver: zodResolver(applicationSchema),
    defaultValues: { role: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async () => {
    setError(null);
    setResumeError(null);
    const fd = new FormData(formRef.current!);
    const res = await applyAction(fd);
    if (res.ok) return setDone(true);
    if (res.error) setError(res.error);
    for (const [k, message] of Object.entries(res.fieldErrors ?? {})) {
      if (k === "resume") setResumeError(message);
      else form.setError(k as keyof ApplicationInput, { message });
    }
  });

  if (done) {
    return (
      <SuccessPanel title="Application received — thank you">
        <p>
          We review every application and reply within a week. If there&apos;s a fit, we&apos;ll
          call to set up a short interview.
        </p>
      </SuccessPanel>
    );
  }

  return (
    <form
      ref={formRef}
      method="post"
      encType="multipart/form-data"
      noValidate
      onSubmit={onSubmit}
      className="relative flex flex-col gap-5"
    >
      {error && <FormMessage>{error}</FormMessage>}
      <Honeypot />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="a-first" label="First name" error={errors.firstName?.message}>
          <Input autoComplete="given-name" {...form.register("firstName")} />
        </FormField>
        <FormField id="a-last" label="Last name" error={errors.lastName?.message}>
          <Input autoComplete="family-name" {...form.register("lastName")} />
        </FormField>
        <FormField id="a-email" label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" {...form.register("email")} />
        </FormField>
        <FormField id="a-phone" label="Phone" error={errors.phone?.message}>
          <Input type="tel" autoComplete="tel" {...form.register("phone")} />
        </FormField>
        <FormField id="a-role" label="Role" error={errors.role?.message}>
          <NativeSelect {...form.register("role")}>
            <option value="">Choose…</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="a-city" label="Where do you live?" error={errors.city?.message}>
          <Input autoComplete="address-level2" {...form.register("city")} />
        </FormField>
      </div>
      <fieldset className="flex flex-col">
        <legend className="mb-1 text-sm font-semibold text-ink">When can you work?</legend>
        <div className="grid sm:grid-cols-2">
          {AVAILABILITY.map((a, i) => (
            <CheckboxField
              key={a}
              id={`a-avail-${i}`}
              label={a}
              value={a}
              {...form.register("availability")}
            />
          ))}
        </div>
        {errors.availability && (
          <p className="text-sm font-medium text-coral">{errors.availability.message}</p>
        )}
      </fieldset>
      <FormField
        id="a-languages"
        label="Languages you speak"
        hint="Optional, e.g. English, Portuguese"
      >
        <Input {...form.register("languages")} />
      </FormField>
      <FormField id="a-experience" label="Cleaning or customer-service experience" hint="Optional">
        <Textarea {...form.register("experience")} />
      </FormField>
      <FormField
        id="a-resume"
        label="Résumé"
        error={resumeError ?? undefined}
        hint="PDF or Word, up to 5 MB."
      >
        <Input
          type="file"
          name="resume"
          accept=".pdf,.doc,.docx,application/pdf"
          className="py-2.5"
        />
      </FormField>
      <CheckboxField
        id="a-vehicle"
        label="I have a car and a valid G licence."
        {...form.register("hasVehicle")}
      />
      <CheckboxField
        id="a-eligible"
        label="I'm legally entitled to work in Canada."
        error={errors.eligibleToWork?.message}
        {...form.register("eligibleToWork")}
      />
      <CheckboxField
        id="a-consent"
        label="You can contact me about my application."
        error={errors.consent?.message}
        {...form.register("consent")}
      />
      <Turnstile />
      <div>
        <Button type="submit" size="lg" disabled={!hydrated || isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
          Send my application
        </Button>
      </div>
    </form>
  );
}
