"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { slaCountdown } from "@/lib/support";
import { cn } from "@/lib/utils";

/** Re-renders the inbox every 30 s so new inbound messages appear (pauses while the tab is hidden). */
export function InboxRefresher({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  React.useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => window.clearInterval(id);
  }, [router, seconds]);
  return null;
}

const TONE = {
  breached: "bg-coral-tint text-coral",
  at_risk: "bg-sun-tint text-sun-ink",
  ok: "bg-neutral-tint text-ink-2",
  met: "bg-green-tint text-green-dark",
  none: "bg-neutral-tint text-ink-2",
} as const;

/** Live SLA countdown chip ("2 h 15 m left" / "40 m overdue"), ticking every minute. */
export function SlaChip({
  dueAt,
  state,
  className,
}: {
  dueAt: string | null;
  state: keyof typeof TONE;
  className?: string;
}) {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  if (!dueAt || state === "none") return null;
  const label =
    state === "met"
      ? "SLA met"
      : state === "breached" && !now
        ? "SLA breached"
        : now
          ? slaCountdown(new Date(dueAt), now)
          : "SLA";
  return (
    <span
      data-sla={state}
      className={cn(
        "inline-flex items-center gap-1 rounded-pill px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONE[state],
        className,
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      <span className="sr-only">SLA: </span>
      {label}
    </span>
  );
}
