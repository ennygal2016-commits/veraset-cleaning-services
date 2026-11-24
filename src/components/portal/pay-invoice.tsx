"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { toast } from "sonner";
import { Lock } from "lucide-react";

import { formatCents } from "@/lib/money";
import { getStripe, stripeAppearance } from "@/lib/stripe-client";
import { Button } from "@/components/ui/button";
import {
  confirmInvoicePaymentAction,
  payInvoiceIntentAction,
} from "@/server/actions/portal-account";

/** "Pay now": creates a PaymentIntent for the balance, then the Payment Element confirms it. */
export function PayInvoice({ invoiceId, dueCents }: { invoiceId: string; dueCents: number }) {
  const stripe = getStripe();
  const [secret, setSecret] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  if (!stripe)
    return (
      <p className="rounded-option bg-sun-tint px-4 py-3 text-sun-ink">
        Online payment isn&apos;t set up in this environment. Please pay by e-Transfer or call us.
      </p>
    );
  if (!secret) {
    return (
      <div className="flex flex-col gap-2">
        <Button
          size="lg"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await payInvoiceIntentAction(invoiceId);
              if (!r.ok) return setError(r.error);
              setSecret(r.clientSecret);
            })
          }
        >
          {pending ? "Preparing…" : `Pay ${formatCents(dueCents)} now`}
        </Button>
        {error && (
          <p role="alert" className="font-medium text-coral">
            {error}
          </p>
        )}
      </div>
    );
  }
  return (
    <Elements stripe={stripe} options={{ clientSecret: secret, appearance: stripeAppearance }}>
      <PayForm invoiceId={invoiceId} dueCents={dueCents} />
    </Elements>
  );
}

function PayForm({ invoiceId, dueCents }: { invoiceId: string; dueCents: number }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    const { error: failed, paymentIntent } = await stripe.confirmPayment({
      elements,
      redirect: "if_required",
      confirmParams: {
        return_url: `${window.location.origin}/account/invoices/${invoiceId}?paid=1`,
      },
    });
    if (failed) {
      setBusy(false);
      return setError(failed.message ?? "The payment didn't go through.");
    }
    const r = await confirmInvoicePaymentAction(invoiceId, paymentIntent!.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    toast.success("Payment received — thank you!");
    router.refresh();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <PaymentElement options={{ layout: "tabs" }} />
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={!stripe || busy}>
        <Lock /> {busy ? "Paying…" : `Pay ${formatCents(dueCents)}`}
      </Button>
    </form>
  );
}
