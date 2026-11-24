"use client";

import * as React from "react";

import { formatCents } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { checkGiftCardAction } from "@/server/actions/booking";

import { SectionLabel } from "./step-shell";

/** Optional gift card at checkout. The checked code is sent with the booking; the balance comes off the invoice. */
export function GiftCardField({ onChange }: { onChange: (code: string) => void }) {
  const [code, setCode] = React.useState("");
  const [status, setStatus] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const check = async () => {
    const value = code.trim().toUpperCase();
    if (!value) return;
    setBusy(true);
    const r = await checkGiftCardAction(value).catch(() => ({
      ok: false as const,
      error: "Couldn't check that code. Try again.",
    }));
    setBusy(false);
    if (r.ok) {
      onChange(value);
      setStatus({
        ok: true,
        text: `Gift card balance ${formatCents(r.balanceCents)} — applied to your invoice after the clean.`,
      });
    } else {
      onChange("");
      setStatus({ ok: false, text: r.error });
    }
  };

  return (
    <section aria-labelledby="gift-heading" className="mt-8">
      <SectionLabel id="gift-heading">Gift card (optional)</SectionLabel>
      <div className="mt-3 flex max-w-md items-end gap-3">
        <FormField id="giftCardCode" label="Gift card code" className="flex-1">
          <Input
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setStatus(null);
              onChange("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void check();
              }
            }}
            placeholder="BN-XXXX-XXXX-XXXX"
            autoComplete="off"
            maxLength={40}
            aria-describedby="gift-status"
          />
        </FormField>
        <Button
          type="button"
          variant="secondary"
          size="lg"
          onClick={check}
          disabled={busy || !code.trim()}
        >
          Check
        </Button>
      </div>
      <p
        id="gift-status"
        role="status"
        className={
          status
            ? status.ok
              ? "mt-2 text-sm text-green-dark"
              : "mt-2 text-sm text-coral"
            : "sr-only"
        }
      >
        {status?.text ?? ""}
      </p>
    </section>
  );
}
