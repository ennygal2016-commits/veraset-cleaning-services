"use client";

// "/pure": Stripe.js is fetched only when loadStripe() runs (the payment step). The default entry
// injects the 1 MB script as an import side effect — e.g. when the home page prefetches /book.
import { loadStripe } from "@stripe/stripe-js/pure";
import type { Appearance, Stripe } from "@stripe/stripe-js";

import { BRAND } from "./brand";

/** Browser Stripe.js, loaded once. Null when no publishable key is configured. */
let promise: Promise<Stripe | null> | null = null;
export function getStripe(): Promise<Stripe | null> | null {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  if (!key) return null;
  return (promise ??= loadStripe(key));
}

export const stripeAppearance: Appearance = {
  theme: "stripe",
  variables: {
    colorPrimary: BRAND.green,
    colorText: BRAND.ink,
    colorDanger: BRAND.coral,
    borderRadius: "12px",
    fontFamily: "Inter, system-ui, sans-serif",
  },
};
