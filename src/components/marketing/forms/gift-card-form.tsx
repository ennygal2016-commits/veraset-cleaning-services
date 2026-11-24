"use client";

import * as React from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatCents } from "@/lib/money";
import { getStripe, stripeAppearance } from "@/lib/stripe-client";
import { cn } from "@/lib/utils";
import { finalizeGiftCardAction, startGiftCardPurchaseAction } from "@/server/actions/gift-cards";

import { Honeypot, SuccessPanel, Turnstile } from "./controls";

const AMOUNTS = [5000, 10000, 15000, 25000];
type Errors = Record<string, string>;

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold text-ink">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm text-coral">
          {error}
        </p>
      )}
    </div>
  );
}

/** Buy a gift card: details, then the Stripe Payment Element; emailed to the recipient once paid. */
export function GiftCardForm() {
  const formRef = React.useRef<HTMLFormElement>(null);
  const [amount, setAmount] = React.useState(10000);
  const [custom, setCustom] = React.useState("");
  const [errors, setErrors] = React.useState<Errors>({});
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const [pay, setPay] = React.useState<{
    id: string;
    clientSecret: string;
    recipient: string;
  } | null>(null);
  const [done, setDone] = React.useState<string | null>(null);

  const cents = custom ? Math.round(Number(custom) * 100) : amount;

  if (done)
    return (
      <SuccessPanel title="Your gift card is on its way">
        We&apos;ve emailed it to {done}, and sent you a receipt.
      </SuccessPanel>
    );
  if (pay) {
    const stripe = getStripe();
    return stripe ? (
      <Elements
        stripe={stripe}
        options={{ clientSecret: pay.clientSecret, appearance: stripeAppearance }}
      >
        <PayStep id={pay.id} cents={cents} onDone={() => setDone(pay.recipient)} />
      </Elements>
    ) : null;
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData(formRef.current!);
    const s = (k: string) => String(fd.get(k) ?? "");
    setError(null);
    start(async () => {
      const r = await startGiftCardPurchaseAction({
        amountCents: Number.isFinite(cents) ? cents : 0,
        purchaserName: s("purchaserName"),
        purchaserEmail: s("purchaserEmail"),
        recipientName: s("recipientName"),
        recipientEmail: s("recipientEmail"),
        message: s("message"),
        website: s("website"),
        turnstileToken: s("cf-turnstile-response") || undefined,
      });
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        return setError(r.error ?? "Please check the highlighted fields.");
      }
      setErrors({});
      if (r.next === "done") setDone(s("recipientEmail"));
      else
        setPay({ id: r.giftCardId, clientSecret: r.clientSecret!, recipient: s("recipientEmail") });
    });
  };

  const err = (k: string) =>
    errors[k] ? { "aria-invalid": true as const, "aria-describedby": `${k}-error` } : {};
  return (
    <form ref={formRef} onSubmit={submit} noValidate className="relative flex flex-col gap-6">
      <Honeypot />
      <fieldset>
        <legend className="mb-3 font-semibold text-ink">Amount</legend>
        <div className="flex flex-wrap gap-2">
          {AMOUNTS.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={!custom && amount === a}
              onClick={() => {
                setAmount(a);
                setCustom("");
              }}
              className={cn(
                "min-h-11 min-w-20 cursor-pointer rounded-pill border px-5 font-semibold",
                !custom && amount === a
                  ? "border-green bg-green-tint text-green-dark"
                  : "border-line-strong text-ink",
              )}
            >
              {formatCents(a)}
            </button>
          ))}
        </div>
        <div className="mt-3 max-w-56">
          <Field
            id="amountCents"
            label="Or another amount ($25 to $1,000)"
            error={errors.amountCents}
          >
            <Input
              id="amountCents"
              inputMode="decimal"
              value={custom}
              onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ""))}
              {...err("amountCents")}
            />
          </Field>
        </div>
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="recipientName" label="Their name" error={errors.recipientName}>
          <Input
            id="recipientName"
            name="recipientName"
            autoComplete="off"
            {...err("recipientName")}
          />
        </Field>
        <Field id="recipientEmail" label="Their email" error={errors.recipientEmail}>
          <Input
            id="recipientEmail"
            name="recipientEmail"
            type="email"
            autoComplete="off"
            {...err("recipientEmail")}
          />
        </Field>
        <Field id="purchaserName" label="Your name" error={errors.purchaserName}>
          <Input
            id="purchaserName"
            name="purchaserName"
            autoComplete="name"
            {...err("purchaserName")}
          />
        </Field>
        <Field
          id="purchaserEmail"
          label="Your email (for the receipt)"
          error={errors.purchaserEmail}
        >
          <Input
            id="purchaserEmail"
            name="purchaserEmail"
            type="email"
            autoComplete="email"
            {...err("purchaserEmail")}
          />
        </Field>
      </div>
      <Field id="message" label="Message (optional)" error={errors.message}>
        <Textarea id="message" name="message" rows={3} maxLength={300} />
      </Field>
      <Turnstile />
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="self-start" disabled={pending}>
        {pending
          ? "One moment..."
          : `Continue · ${Number.isFinite(cents) && cents > 0 ? formatCents(cents) : "$0"}`}
      </Button>
    </form>
  );
}

function PayStep({ id, cents, onDone }: { id: string; cents: number; onDone: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    const { error: declined } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: `${window.location.origin}/gift-cards?paid=${id}` },
      redirect: "if_required",
    });
    if (declined) {
      setBusy(false);
      return setError(declined.message ?? "Your card was declined.");
    }
    const r = await finalizeGiftCardAction(id);
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error);
  };
  return (
    <form onSubmit={pay} className="flex flex-col gap-5">
      <PaymentElement options={{ layout: "tabs" }} />
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="self-start" disabled={busy || !stripe}>
        {busy ? "Paying..." : `Pay ${formatCents(cents)}`}
      </Button>
    </form>
  );
}
