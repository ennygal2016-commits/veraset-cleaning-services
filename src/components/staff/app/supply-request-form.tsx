"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Minus, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cancelSupplyRequestAction, requestSuppliesAction } from "@/server/actions/inventory";

type Item = { id: string; name: string; unit: string; category: string };

/** Cleaner's supply request: +/− per item (big touch targets), a note, send. */
export function SupplyRequestForm({ items }: { items: Item[] }) {
  const router = useRouter();
  const [qty, setQty] = React.useState<Record<string, number>>({});
  const [note, setNote] = React.useState("");
  const [pending, start] = React.useTransition();
  const chosen = Object.entries(qty).filter(([, q]) => q > 0);
  const step = (id: string, d: number) =>
    setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(50, (q[id] ?? 0) + d)) }));
  const categories = [...new Set(items.map((i) => i.category))];
  return (
    <form
      aria-label="Request supplies"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await requestSuppliesAction({
            lines: chosen.map(([itemId, quantity]) => ({ itemId, quantity })),
            note,
          });
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.message ?? "Sent");
          setQty({});
          setNote("");
          router.refresh();
        });
      }}
    >
      {categories.map((c) => (
        <fieldset key={c} className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-bold text-ink-2">{c}</legend>
          {items
            .filter((i) => i.category === c)
            .map((i) => (
              <div
                key={i.id}
                className="flex items-center justify-between gap-2 rounded-xl px-1 py-1"
              >
                <span className="min-w-0 text-[15px]">
                  <span id={`sup-${i.id}`} className="block text-ink">
                    {i.name}
                  </span>
                  <span className="text-xs text-ink-muted">{i.unit}</span>
                </span>
                <span
                  className="flex items-center gap-1"
                  role="group"
                  aria-labelledby={`sup-${i.id}`}
                >
                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    aria-label={`One fewer ${i.name}`}
                    disabled={!qty[i.id]}
                    onClick={() => step(i.id, -1)}
                  >
                    <Minus aria-hidden />
                  </Button>
                  <output
                    aria-live="polite"
                    className="w-8 text-center font-semibold tabular-nums"
                    data-qty={i.id}
                  >
                    {qty[i.id] ?? 0}
                  </output>
                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    aria-label={`One more ${i.name}`}
                    onClick={() => step(i.id, 1)}
                  >
                    <Plus aria-hidden />
                  </Button>
                </span>
              </div>
            ))}
        </fieldset>
      ))}
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Note for the office (optional)
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
          className="rounded-input border border-line-strong bg-surface p-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green"
        />
      </label>
      <Button type="submit" size="lg" disabled={pending || !chosen.length}>
        {pending
          ? "Sending…"
          : chosen.length
            ? `Send request (${chosen.reduce((s, [, q]) => s + q, 0)} items)`
            : "Choose items"}
      </Button>
    </form>
  );
}

export function CancelRequestButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await cancelSupplyRequestAction(id);
          if (!r.ok) return void toast.error(r.error);
          toast.success("Request cancelled");
          router.refresh();
        })
      }
    >
      Cancel
    </Button>
  );
}
