"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { waitlistAction } from "@/server/actions/booking";

/** Outside every service zone: creates a Lead with status WAITLIST. */
export function WaitlistForm({
  postalCode,
  serviceSlug,
}: {
  postalCode: string;
  serviceSlug: string;
}) {
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  const [pending, start] = React.useTransition();

  if (done) {
    return (
      <p role="status" className="mt-4 flex items-center gap-2 font-semibold text-green-dark">
        <CheckCircle2 aria-hidden className="size-5" /> You&apos;re on the list — we&apos;ll email
        you when we serve {postalCode}.
      </p>
    );
  }
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const r = await waitlistAction({
        postalCode,
        serviceSlug,
        firstName: String(fd.get("firstName") ?? ""),
        email: String(fd.get("email") ?? ""),
      });
      if (r.ok) return setDone(true);
      setErrors("fieldErrors" in r && r.fieldErrors ? r.fieldErrors : {});
      setError("error" in r && r.error ? r.error : null);
    });
  };
  return (
    <form
      onSubmit={submit}
      noValidate
      className="mt-5 grid gap-4 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end"
    >
      <FormField id="wl-first" label="First name" error={errors.firstName}>
        <Input name="firstName" autoComplete="given-name" required />
      </FormField>
      <FormField id="wl-email" label="Email" error={errors.email}>
        <Input name="email" type="email" autoComplete="email" required />
      </FormField>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Joining…" : "Join the waitlist"}
      </Button>
      {error && (
        <p role="alert" className="text-sm font-medium text-coral sm:col-span-3">
          {error}
        </p>
      )}
      <p className="text-sm text-ink-muted sm:col-span-3">
        We&apos;ll only email you about service in your area.
      </p>
    </form>
  );
}
