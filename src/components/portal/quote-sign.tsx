"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PenLine } from "lucide-react";

import { formatCents } from "@/lib/money";
import { quoteTotals } from "@/lib/quote-math";
import { CheckboxField } from "@/components/marketing/forms/controls";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { acceptQuoteAction } from "@/server/actions/portal-account";

type Line = {
  id: string;
  description: string;
  quantity: number;
  unitPriceCents: number;
  isOptional: boolean;
};

/**
 * Optional extras (ticked by the client, live total) + e-signature: typed name and explicit
 * consent. The server recomputes the price from the ticked items and stores name, time, IP, UA.
 */
export function QuoteSign({
  quoteId,
  wording,
  lines,
  discount,
  taxRateBps,
}: {
  quoteId: string;
  wording: string;
  lines: Line[];
  discount: { discountCents: number; discountBps: number | null };
  taxRateBps: number;
}) {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [agree, setAgree] = React.useState(false);
  const [chosen, setChosen] = React.useState<Set<string>>(new Set());
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const optional = lines.filter((l) => l.isOptional);
  const t = quoteTotals(
    lines.map((l) => ({ ...l, isSelected: !l.isOptional || chosen.has(l.id) })),
    discount,
    taxRateBps,
  );

  const toggle = (id: string, on: boolean) =>
    setChosen((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await acceptQuoteAction(quoteId, { name, agree, optionalLineIds: [...chosen] });
      if (!r.ok) {
        setErrors("fieldErrors" in r && r.fieldErrors ? r.fieldErrors : {});
        setError("error" in r && r.error ? r.error : null);
        return;
      }
      toast.success("Quote accepted. Your visits are booked.");
      router.refresh();
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      {optional.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold text-ink">Optional extras</legend>
          {optional.map((l) => (
            <label
              key={l.id}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-input border border-line px-3 py-2 has-[:checked]:border-green has-[:checked]:bg-green-tint"
            >
              <input
                type="checkbox"
                className="size-5 accent-green"
                checked={chosen.has(l.id)}
                onChange={(e) => toggle(l.id, e.target.checked)}
              />
              <span className="flex-1 text-[15px] text-ink">{l.description}</span>
              <span className="text-ink-2 tabular-nums">
                +{formatCents(l.quantity * l.unitPriceCents)}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <dl className="flex flex-col gap-1.5 text-[15px]" aria-live="polite">
        <div className="flex justify-between">
          <dt className="text-ink-2">Subtotal</dt>
          <dd className="tabular-nums">{formatCents(t.subtotalCents)}</dd>
        </div>
        {t.discountCents > 0 && (
          <div className="flex justify-between">
            <dt className="text-ink-2">Discount</dt>
            <dd className="tabular-nums">{formatCents(-t.discountCents)}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt className="text-ink-2">HST</dt>
          <dd className="tabular-nums">{formatCents(t.taxCents)}</dd>
        </div>
        <div className="flex justify-between border-t border-line pt-2 text-lg font-bold">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatCents(t.totalCents)}</dd>
        </div>
      </dl>
      <FormField id="sig-name" label="Type your full name" error={errors.name}>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          className="font-display text-xl"
        />
      </FormField>
      <CheckboxField
        id="sig-agree"
        checked={agree}
        onChange={(e) => setAgree(e.target.checked)}
        label={wording}
        error={errors.agree}
        value={undefined}
      />
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending} className="self-start">
        <PenLine /> {pending ? "Signing…" : `Accept and sign · ${formatCents(t.totalCents)}`}
      </Button>
    </form>
  );
}
