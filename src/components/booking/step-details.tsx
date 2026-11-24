"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { Stripe, StripeElements } from "@stripe/stripe-js";
import { Loader2, Lock } from "lucide-react";

import { normalizePostal } from "@/lib/postal";
import { getStripe, stripeAppearance } from "@/lib/stripe-client";
import { type WizardState } from "@/lib/booking";
import { formatCents } from "@/lib/money";
import { bookingDetailsSchema, type BookingDetails } from "@/lib/validation/booking";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-field";
import { captureEmailAction, finalizeAction, reserveAction } from "@/server/actions/booking";

import { DetailsFields } from "./details-fields";
import { GiftCardField } from "./gift-card-field";
import { SectionLabel, StepFooter, StepHeading } from "./step-shell";
import { quoteInputOf } from "./use-wizard";

type Props = {
  state: WizardState;
  totalCents: number | null;
  onBack: () => void;
  onSlotTaken: (message: string) => void;
};

/** Step 4. With a Stripe key the card is saved through a SetupIntent (deferred-intent Payment Element). */
export function StepDetails(props: Props) {
  const stripe = getStripe();
  if (!stripe) return <DetailsForm {...props} pay={null} />;
  return (
    <Elements
      stripe={stripe}
      options={{ mode: "setup", currency: "cad", appearance: stripeAppearance }}
    >
      <StripeBridge {...props} />
    </Elements>
  );
}

function StripeBridge(props: Props) {
  const stripe = useStripe();
  const elements = useElements();
  return <DetailsForm {...props} pay={{ stripe, elements }} />;
}

function DetailsForm({
  state,
  totalCents,
  onBack,
  onSlotTaken,
  pay,
}: Props & { pay: { stripe: Stripe | null; elements: StripeElements | null } | null }) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [giftCardCode, setGiftCardCode] = React.useState("");
  const form = useForm<BookingDetails>({
    resolver: zodResolver(bookingDetailsSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      line1: "",
      city: "Sudbury",
      entryMethod: "HOME",
      smsOptIn: true,
      marketingOptIn: false,
    },
    mode: "onTouched",
  });

  const captureEmail = (email: string) => {
    if (!email || !state.k) return;
    void captureEmailAction({
      key: state.k,
      email,
      firstName: form.getValues("firstName"),
      serviceSlug: state.service,
      resumeQuery: window.location.search,
    });
  };

  const onPickedPostal = (postal?: string) => {
    if (postal && normalizePostal(postal) !== state.postal) {
      form.setError("line1", {
        message: `That address is in ${normalizePostal(postal) ?? postal}, not ${state.postal}. Go back to step 1 to change your postal code.`,
      });
    }
  };

  const submit = form.handleSubmit(async (details) => {
    setError(null);
    setBusy(true);
    try {
      if (pay) {
        if (!pay.stripe || !pay.elements)
          return setError("Payment form is still loading. Try again in a moment.");
        const { error: invalid } = await pay.elements.submit();
        if (invalid) return setError(invalid.message ?? "Check your card details.");
      }
      const r = await reserveAction({
        key: state.k,
        quote: { ...quoteInputOf(state), windowStart: state.slot, postalCode: state.postal },
        details,
        referralCode: state.ref || undefined,
        giftCardCode: giftCardCode || undefined,
      });
      if (!r.ok) {
        if (r.code === "slot_unavailable") return onSlotTaken(r.error);
        for (const [k, m] of Object.entries(r.fieldErrors ?? {}))
          form.setError(k as keyof BookingDetails, { message: m });
        return setError(r.error);
      }
      const confirmUrl = `/book/confirmation?job=${encodeURIComponent(r.jobId)}&k=${encodeURIComponent(state.k)}`;
      if (r.next === "pay") {
        if (!pay?.stripe || !pay.elements || !r.clientSecret)
          return setError("Online payment isn't available right now. Please call us.");
        const { error: declined } = await pay.stripe.confirmSetup({
          elements: pay.elements,
          clientSecret: r.clientSecret,
          confirmParams: {
            return_url: `${window.location.origin}${confirmUrl}`,
            payment_method_data: {
              billing_details: {
                name: `${details.firstName} ${details.lastName}`,
                email: details.email,
                phone: details.phone,
              },
            },
          },
          redirect: "if_required",
        });
        if (declined)
          return setError(declined.message ?? "Your card was declined. Try another card.");
        const fin = await finalizeAction(r.jobId, state.k);
        if (!fin.ok) return setError(fin.error);
      }
      router.push(confirmUrl);
    } catch {
      setError("Something went wrong. Please try again, or call us to book.");
    } finally {
      setBusy(false);
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <StepHeading title="Your details">
        We&apos;ll send your confirmation and a sign-in link to your email.
      </StepHeading>
      {state.ref && (
        <p
          className="mb-6 rounded-option bg-green-tint px-4 py-3 text-[15px] text-green-dark"
          data-testid="referral-banner"
        >
          You were referred by a friend. You&apos;ll both get account credit after your first clean
          is completed and paid.
        </p>
      )}
      <DetailsFields
        form={form}
        onEmailBlur={captureEmail}
        onPickedPostal={onPickedPostal}
        postal={state.postal}
      />
      <GiftCardField onChange={setGiftCardCode} />

      <section aria-labelledby="pay-heading" className="mt-8">
        <SectionLabel id="pay-heading">Payment</SectionLabel>
        <p className="mt-2 flex items-center gap-2 text-[15px] text-ink-2">
          <Lock aria-hidden className="size-4 text-green" /> Your card is saved securely with Stripe
          and charged after each clean — not today.
        </p>
        <div className="mt-4">
          {pay ? (
            <PaymentElement options={{ layout: "tabs" }} />
          ) : (
            <p className="rounded-option bg-sun-tint px-4 py-3 text-sm text-sun-ink">
              Card payments aren&apos;t configured in this environment. Development bookings are
              confirmed without a card.
            </p>
          )}
        </div>
      </section>

      {error && (
        <div className="mt-6">
          <FormMessage>{error}</FormMessage>
        </div>
      )}
      <StepFooter>
        <Button type="button" variant="ghost" size="lg" onClick={onBack} disabled={busy}>
          Back
        </Button>
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? <Loader2 aria-hidden className="size-5 animate-spin" /> : null}
          {busy
            ? "Booking…"
            : `Book my clean${totalCents != null ? ` · ${formatCents(totalCents)}` : ""}`}
        </Button>
      </StepFooter>
    </form>
  );
}
