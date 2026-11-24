"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { unsubscribeAction } from "@/server/actions/gift-cards";

export function UnsubscribeForm({ token, email }: { token: string; email: string }) {
  const [state, setState] = React.useState<{ done: boolean; error?: string }>({ done: false });
  const [pending, start] = React.useTransition();
  if (state.done)
    return (
      <p role="status" className="mt-4 flex items-start gap-2 text-lg text-green-dark">
        <Check aria-hidden className="mt-1 size-5 shrink-0" /> Done. {email} won&apos;t receive
        marketing email from us any more.
      </p>
    );
  return (
    <div className="mt-4 flex flex-col gap-4">
      <p className="text-ink-2">
        Stop offers and cleaning tips to <strong className="text-ink">{email}</strong>?
      </p>
      {state.error && (
        <p role="alert" className="text-coral">
          {state.error}
        </p>
      )}
      <Button
        size="lg"
        className="self-start"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await unsubscribeAction(token);
            setState(r.ok ? { done: true } : { done: false, error: r.error });
          })
        }
      >
        {pending ? "Unsubscribing…" : "Unsubscribe"}
      </Button>
    </div>
  );
}
