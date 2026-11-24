"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { toast } from "sonner";
import { CreditCard, Plus } from "lucide-react";

import { getStripe, stripeAppearance } from "@/lib/stripe-client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  autoPayAction,
  cardSetupIntentAction,
  removeCardAction,
  setDefaultCardAction,
} from "@/server/actions/portal-account";
import type { SavedCard } from "@/server/services/portal/invoices";

/** Saved cards (Stripe), add a card (SetupIntent), default, remove, and the auto-pay switch. */
export function SavedCards({ cards, autoPay }: { cards: SavedCard[]; autoPay: boolean }) {
  const router = useRouter();
  const stripe = getStripe();
  const [adding, setAdding] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        toast.error(r.error ?? "Something went wrong.");
        return;
      }
      toast.success(done);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-4 rounded-option border border-line px-4 py-3">
        <label htmlFor="autopay" className="flex flex-col">
          <span className="font-semibold text-ink">Auto-pay</span>
          <span className="text-sm text-ink-2">
            Charge my default card when each invoice is issued.
          </span>
        </label>
        <Switch
          id="autopay"
          checked={autoPay}
          disabled={pending}
          onCheckedChange={(on) =>
            act(() => autoPayAction(on), on ? "Auto-pay is on." : "Auto-pay is off.")
          }
        />
      </div>

      {!stripe ? (
        <p className="text-ink-2">Card management isn&apos;t set up in this environment.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {cards.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-option border border-line px-4 py-3"
              >
                <span className="flex items-center gap-3">
                  <CreditCard aria-hidden className="size-5 text-green" />
                  <span className="font-semibold text-ink capitalize">
                    {c.brand} ···· {c.last4}
                  </span>
                  <span className="text-sm text-ink-muted">
                    exp {String(c.expMonth).padStart(2, "0")}/{String(c.expYear).slice(-2)}
                  </span>
                  {c.isDefault && (
                    <span className="rounded-pill bg-green-tint px-2.5 py-0.5 text-xs font-semibold text-green-dark">
                      Default
                    </span>
                  )}
                </span>
                <span className="flex gap-2">
                  {!c.isDefault && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => act(() => setDefaultCardAction(c.id), "Default card updated.")}
                    >
                      Make default
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() =>
                      confirm(`Remove ${c.brand} ending ${c.last4}?`) &&
                      act(() => removeCardAction(c.id), "Card removed.")
                    }
                  >
                    Remove<span className="sr-only"> card ending {c.last4}</span>
                  </Button>
                </span>
              </li>
            ))}
            {cards.length === 0 && <li className="text-ink-2">No saved cards yet.</li>}
          </ul>
          {adding ? (
            <Elements
              stripe={stripe}
              options={{ clientSecret: adding, appearance: stripeAppearance }}
            >
              <AddCardForm
                onDone={() => {
                  setAdding(null);
                  router.refresh();
                }}
              />
            </Elements>
          ) : (
            <Button
              variant="secondary"
              className="self-start"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await cardSetupIntentAction();
                  if (!r.ok) {
                    toast.error(r.error);
                    return;
                  }
                  setAdding(r.clientSecret);
                })
              }
            >
              <Plus /> Add a card
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function AddCardForm({ onDone }: { onDone: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    const { error: failed, setupIntent } = await stripe.confirmSetup({
      elements,
      redirect: "if_required",
      confirmParams: { return_url: `${window.location.origin}/account/invoices` },
    });
    if (failed) {
      setBusy(false);
      return setError(failed.message ?? "That card couldn't be saved.");
    }
    const pm =
      typeof setupIntent?.payment_method === "string"
        ? setupIntent.payment_method
        : setupIntent?.payment_method?.id;
    if (pm) await setDefaultCardAction(pm);
    setBusy(false);
    toast.success("Card saved.");
    onDone();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-option border border-line p-4">
      <PaymentElement options={{ layout: "tabs" }} />
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" disabled={!stripe || busy} className="self-start">
        {busy ? "Saving…" : "Save card"}
      </Button>
    </form>
  );
}
