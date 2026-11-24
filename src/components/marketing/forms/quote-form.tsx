"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";

import { useHydrated } from "@/lib/use-hydrated";
import {
  isResidentialType,
  PROPERTY_TYPES,
  QUOTE_FREQUENCIES,
  quoteSchema,
  type QuoteInput,
} from "@/lib/validation/public-forms";
import { quoteAction } from "@/server/actions/public-forms";
import { Button } from "@/components/ui/button";
import { FormField, FormMessage } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { CheckboxField, Honeypot, NativeSelect, SuccessPanel, Turnstile } from "./controls";

type Props = {
  services: { slug: string; name: string; category: string }[];
  phone: { display: string; href: string };
};

const today = () => new Date().toISOString().slice(0, 10);

export function QuoteForm({ services, phone }: Props) {
  const params = useSearchParams();
  const hydrated = useHydrated();
  const formRef = React.useRef<HTMLFormElement>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [outside, setOutside] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<{ waitlisted: boolean } | null>(null);
  const business = params.get("type") === "business";
  const form = useForm<QuoteInput>({
    resolver: zodResolver(quoteSchema),
    defaultValues: {
      serviceSlug: params.get("service") ?? (business ? "office-cleaning" : ""),
      propertyType: business ? "OFFICE" : "",
      frequency: "",
    },
  });
  const { errors, isSubmitting } = form.formState;
  const residential = isResidentialType(String(form.watch("propertyType") ?? ""));

  const send = async (joinWaitlist: boolean) => {
    setError(null);
    const fd = new FormData(formRef.current!);
    fd.set("consent", "true");
    if (joinWaitlist) fd.set("joinWaitlist", "true");
    const res = await quoteAction(fd);
    if (res.ok) return setDone({ waitlisted: res.waitlisted });
    if (res.outsideArea) return setOutside(res.outsideArea.postalCode);
    if (res.error) setError(res.error);
    for (const [k, message] of Object.entries(res.fieldErrors ?? {}))
      form.setError(k as keyof QuoteInput, { message });
  };

  if (done) {
    return (
      <SuccessPanel
        title={done.waitlisted ? "You're on the waitlist" : "Thanks — we've got your request"}
      >
        {done.waitlisted ? (
          <p>We&apos;ll email you as soon as we start cleaning in your area.</p>
        ) : (
          <p>
            Someone from our office will reply within one business day. Need us sooner? Call{" "}
            <a className="font-semibold text-green underline" href={phone.href}>
              {phone.display}
            </a>
            .
          </p>
        )}
      </SuccessPanel>
    );
  }

  return (
    <form
      ref={formRef}
      method="post"
      encType="multipart/form-data"
      noValidate
      onSubmit={form.handleSubmit(() => send(false))}
      className="relative flex flex-col gap-5"
    >
      {error && <FormMessage>{error}</FormMessage>}
      <Honeypot />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="q-name" label="Name" error={errors.name?.message}>
          <Input autoComplete="name" {...form.register("name")} />
        </FormField>
        <FormField id="q-email" label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" inputMode="email" {...form.register("email")} />
        </FormField>
        <FormField id="q-phone" label="Phone" error={errors.phone?.message}>
          <Input type="tel" autoComplete="tel" inputMode="tel" {...form.register("phone")} />
        </FormField>
        <FormField
          id="q-postal"
          label="Postal code"
          error={errors.postalCode?.message}
          hint="We'll check it's in our service area."
        >
          <Input
            autoComplete="postal-code"
            maxLength={7}
            className="uppercase"
            {...form.register("postalCode", { onChange: () => setOutside(null) })}
          />
        </FormField>
        <FormField id="q-type" label="Property type" error={errors.propertyType?.message}>
          <NativeSelect {...form.register("propertyType")}>
            <option value="">Choose…</option>
            {PROPERTY_TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="q-service" label="Service" error={errors.serviceSlug?.message}>
          <NativeSelect {...form.register("serviceSlug")}>
            <option value="">Choose…</option>
            {services.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="q-frequency" label="How often" error={errors.frequency?.message}>
          <NativeSelect {...form.register("frequency")}>
            <option value="">Choose…</option>
            {QUOTE_FREQUENCIES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField
          id="q-sqft"
          label="Approx. square footage"
          error={errors.sqft?.message}
          hint="Optional"
        >
          <Input type="number" inputMode="numeric" min={100} step={50} {...form.register("sqft")} />
        </FormField>
        {residential && (
          <>
            <FormField id="q-bed" label="Bedrooms" error={errors.bedrooms?.message}>
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={12}
                {...form.register("bedrooms")}
              />
            </FormField>
            <FormField id="q-bath" label="Bathrooms" error={errors.bathrooms?.message}>
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={12}
                {...form.register("bathrooms")}
              />
            </FormField>
          </>
        )}
        <FormField
          id="q-date"
          label="Preferred date"
          error={errors.preferredDate?.message}
          hint="Optional"
        >
          <Input type="date" min={today()} {...form.register("preferredDate")} />
        </FormField>
        <FormField
          id="q-photos"
          label="Photos"
          hint="Optional — up to 5 JPG, PNG or WebP, 5 MB each."
        >
          <Input
            type="file"
            name="photos"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="py-2.5"
          />
        </FormField>
      </div>
      <FormField
        id="q-message"
        label="Anything we should know?"
        error={errors.message?.message}
        hint="Optional — rooms to focus on, access, pets, hours."
      >
        <Textarea {...form.register("message")} />
      </FormField>
      <CheckboxField
        id="q-consent"
        label="You can contact me by email or phone about this request."
        error={errors.consent?.message}
        {...form.register("consent")}
      />
      <Turnstile />
      {outside && (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl bg-sun-tint p-5 text-ink">
          <p className="font-semibold">We don&apos;t clean in {outside} yet.</p>
          <p className="text-[15px] text-ink-2">
            Join the waitlist and we&apos;ll email you when we start in your area.
          </p>
          <div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={form.handleSubmit(() => send(true))}
            >
              Join the waitlist
            </Button>
          </div>
        </div>
      )}
      <div>
        <Button type="submit" size="lg" disabled={!hydrated || isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
          Send my request
        </Button>
      </div>
    </form>
  );
}
