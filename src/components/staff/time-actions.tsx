"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { requestTimeOffAction } from "@/server/actions/staff";

export function TimeOffForm() {
  const router = useRouter();
  const [v, setV] = React.useState({ start: "", end: "", reason: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await requestTimeOffAction({ ...v, end: v.end || v.start });
          if (!r.ok) return setError(r.error);
          setError(null);
          toast.success("Request sent to the office");
          setV({ start: "", end: "", reason: "" });
          router.refresh();
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        First day off
        <input
          type="date"
          className="min-h-11 rounded-input border border-line-strong px-3"
          value={v.start}
          onChange={(e) => setV({ ...v, start: e.target.value })}
          required
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Last day off
        <input
          type="date"
          className="min-h-11 rounded-input border border-line-strong px-3"
          value={v.end}
          min={v.start}
          onChange={(e) => setV({ ...v, end: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
        Reason (optional)
        <input
          className="min-h-11 rounded-input border border-line-strong px-3"
          value={v.reason}
          onChange={(e) => setV({ ...v, reason: e.target.value })}
        />
      </label>
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending || !v.start}>
        {pending ? "Sending…" : "Request time off"}
      </Button>
    </form>
  );
}
