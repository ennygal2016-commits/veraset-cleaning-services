"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { saveAdSpendAction } from "@/server/actions/reports";

const control =
  "min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-green";
const label = "flex flex-col gap-1 text-sm font-semibold text-ink-2";

/** Monthly ad spend per source (replaces that month's figure). Drives cost per lead / per win. */
export function AdSpendForm({
  sources,
  defaultMonth,
}: {
  sources: [string, string][];
  defaultMonth: string;
}) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <section
      aria-labelledby="spend-title"
      className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5"
    >
      <h2 id="spend-title" className="font-display text-lg font-bold text-ink">
        Ad spend
      </h2>
      <p className="text-sm text-ink-2">
        Enter what you spent per source for a month (before tax). Saving again replaces that
        month&apos;s figure.
      </p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const r = await saveAdSpendAction({
              month: String(fd.get("month")),
              source: String(fd.get("source")),
              amount: Number(fd.get("amount")),
              note: String(fd.get("note") ?? ""),
            });
            if (!r.ok) return setError(r.error);
            setError(null);
            toast.success("Ad spend saved");
            router.refresh();
          });
        }}
      >
        <label className={label}>
          Month
          <input
            type="month"
            name="month"
            defaultValue={defaultMonth}
            required
            className={control}
          />
        </label>
        <label className={label}>
          Source
          <select name="source" className={control} defaultValue="GOOGLE_LSA">
            {sources.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Amount ($)
          <input name="amount" inputMode="decimal" required className={`${control} w-32`} />
        </label>
        <label className={label}>
          Note
          <input name="note" maxLength={200} className={control} />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center rounded-pill bg-green px-5 text-[15px] font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save spend"}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-coral">
          {error}
        </p>
      )}
    </section>
  );
}
