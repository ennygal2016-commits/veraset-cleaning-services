"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { parseWizardState, serializeWizardState, type WizardState } from "@/lib/booking";
import type { QuoteInput } from "@/lib/validation/booking";

/**
 * Wizard state lives in the URL (refresh/back keep progress). Field edits use replaceState;
 * step changes use pushState so the browser Back button walks back through steps. Next.js syncs
 * native history calls with useSearchParams without a server round trip.
 */
export function useWizard() {
  const params = useSearchParams();
  const pathname = usePathname();
  const state = React.useMemo(
    () => parseWizardState(new URLSearchParams(params.toString())) as WizardState,
    [params],
  );
  const stateRef = React.useRef(state);
  stateRef.current = state;

  const update = React.useCallback(
    (patch: Partial<WizardState>, opts: { push?: boolean } = {}) => {
      const next = { ...stateRef.current, ...patch };
      const url = `${pathname}?${serializeWizardState(next)}`;
      if (opts.push) window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [pathname],
  );

  // One idempotency key per booking attempt, kept in the URL so a refresh can't double-book.
  React.useEffect(() => {
    if (!state.k) update({ k: crypto.randomUUID() });
  }, [state.k, update]);

  const goTo = React.useCallback(
    (step: WizardState["step"]) => {
      update({ step }, { push: true });
      requestAnimationFrame(() => document.getElementById("booking-step-heading")?.focus());
    },
    [update],
  );

  return { state, update, goTo };
}

export function quoteInputOf(s: WizardState, withSlot = true): QuoteInput {
  return {
    serviceSlug: s.service,
    propertyType: s.type,
    sizeBand: s.size,
    bedrooms: s.beds,
    bathrooms: s.baths,
    addOnSlugs: s.addons,
    dirtiness: s.dirt,
    hasPets: s.pets,
    frequency: s.freq,
    windowStart: withSlot && s.slot ? s.slot : null,
    postalCode: s.postal || undefined,
    promoCode: s.promo || undefined,
  };
}

/** Debounced async loader that ignores stale responses. */
export function useLatest<T>(load: () => Promise<T>, deps: React.DependencyList, delay = 150) {
  const [value, setValue] = React.useState<T | null>(null);
  const [loading, setLoading] = React.useState(false);
  const seq = React.useRef(0);
  React.useEffect(() => {
    const id = ++seq.current;
    setLoading(true);
    const t = setTimeout(() => {
      load()
        .then((v) => id === seq.current && setValue(v))
        .finally(() => id === seq.current && setLoading(false));
    }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { value, loading };
}
