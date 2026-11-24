"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { CheckCircle2, Lock, ShieldCheck } from "lucide-react";

import { formatCents } from "@/lib/money";
import { getStripe, stripeAppearance } from "@/lib/stripe-client";
import { Button } from "@/components/ui/button";
import { confirmPayLinkAction, payLinkIntentAction } from "@/server/actions/pay-link";

type PendingAuth = { clientSecret: string; paymentMethodId: string; card: string | null };

/** Pay the balance from the emailed link: confirm a 3-D Secure charge with the saved card, or pay with the Payment Element. */
export function PayLinkForm({
  token,
  balanceCents,
  pendingAuth,
}: {
  token: string;
  balanceCents: number;
  pendingAuth: PendingAuth | null;
}) {
  const stripe = getStripe();
  const router = useRouter();
  const [secret, setSecret] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [paid, setPaid] = React.useState(false);
  const [pending, start] = React.useTransition();
  if (paid)
    return (
      <p
        role="status"
        className="flex items-center gap-2 rounded-option bg-green-tint px-4 py-3 font-semibold text-green-dark"
      >
        <CheckCircle2 aria-hidden className="size-5" /> Payment received. Thank you! A receipt is on
        its way.
      </p>
    );
  if (!stripe)
    return (
      <p className="rounded-option bg-sun-tint px-4 py-3 text-sun-ink">
        Online payment isn&apos;t available right now. Please pay by Interac e-Transfer or call us.
      </p>
    );

  const confirmSaved = () =>
    start(async () => {
      setError(null);
      const s = await stripe;
      if (!s || !pendingAuth) return;
      const { error: failed, paymentIntent } = await s.confirmCardPayment(
        pendingAuth.clientSecret,
        { payment_method: pendingAuth.paymentMethodId },
      );
      if (failed) return setError(failed.message ?? "Your bank didn't approve the payment.");
      const r = await confirmPayLinkAction(token, paymentIntent!.id);
      if (!r.ok) return setError(r.error);
      setPaid(true);
      router.refresh();
    });

  if (!secret) {
    return (
      <div className="flex flex-col gap-3">
        {pendingAuth && (
          <div className="flex flex-col gap-3 rounded-option border border-sun bg-sun-tint p-4">
            <p className="text-sun-ink">
              <ShieldCheck aria-hidden className="mr-1 inline size-5 align-text-bottom" /> Your bank
              asked you to confirm this payment
              {pendingAuth.card ? ` on your ${pendingAuth.card}` : ""}.
            </p>
            <Button size="lg" disabled={pending} onClick={confirmSaved}>
              {pending ? "Waiting for your bank…" : `Confirm ${formatCents(balanceCents)} payment`}
            </Button>
          </div>
        )}
        <Button
          size="lg"
          variant={pendingAuth ? "secondary" : "primary"}
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await payLinkIntentAction(token);
              if (!r.ok) return setError(r.error);
              setSecret(r.clientSecret);
            })
          }
        >
          {pendingAuth
            ? "Pay with a different card"
            : pending
              ? "Preparing…"
              : `Pay ${formatCents(balanceCents)}`}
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
      <ElementForm
        token={token}
        balanceCents={balanceCents}
        onPaid={() => {
          setPaid(true);
          router.refresh();
        }}
      />
    </Elements>
  );
}

function ElementForm({
  token,
  balanceCents,
  onPaid,
}: {
  token: string;
  balanceCents: number;
  onPaid: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!stripe || !elements) return;
        setBusy(true);
        setError(null);
        const { error: failed, paymentIntent } = await stripe.confirmPayment({
          elements,
          redirect: "if_required",
          confirmParams: { return_url: window.location.href },
        });
        if (failed) {
          setBusy(false);
          return setError(failed.message ?? "The payment didn't go through.");
        }
        const r = await confirmPayLinkAction(token, paymentIntent!.id);
        setBusy(false);
        if (!r.ok) return setError(r.error);
        onPaid();
      }}
    >
      <PaymentElement options={{ layout: "tabs" }} />
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={!stripe || busy}>
        <Lock aria-hidden /> {busy ? "Paying…" : `Pay ${formatCents(balanceCents)}`}
      </Button>
    </form>
  );
}
