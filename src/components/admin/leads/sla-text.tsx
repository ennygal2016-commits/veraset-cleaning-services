"use client";

import * as React from "react";
import { Clock } from "lucide-react";

import { cn } from "@/lib/utils";
import { formatMinutes, slaState } from "@/lib/pipeline";

/** Response-SLA countdown: "Reply in 2 h 10 min", red "SLA breached · 35 min" once overdue. Ticks every 30 s. */
export function SlaText({
  status,
  slaDueAt,
  firstRespondedAt,
  dueTask,
  className,
}: {
  status: string;
  slaDueAt: string | null;
  firstRespondedAt: string | null;
  dueTask?: { title: string; dueAt: string | null } | null;
  className?: string;
}) {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const at = now ?? new Date(0);
  const sla = slaState({ status, slaDueAt, firstRespondedAt }, at);

  let text: string | null = null;
  let tone: "breach" | "warn" | "muted" = "muted";
  if (sla.kind === "breached") {
    text = `SLA breached · ${formatMinutes(sla.minutesOver)} over`;
    tone = "breach";
  } else if (sla.kind === "running") {
    text = `Reply in ${formatMinutes(sla.minutesLeft)}`;
    tone = sla.minutesLeft <= 60 ? "warn" : "muted";
  } else if (dueTask?.dueAt) {
    const mins = Math.round((new Date(dueTask.dueAt).getTime() - at.getTime()) / 60_000);
    text =
      mins < 0
        ? `${dueTask.title} · overdue ${formatMinutes(-mins)}`
        : `${dueTask.title} · due in ${formatMinutes(mins)}`;
    tone = mins < 0 ? "breach" : "muted";
  }
  if (!text || !now)
    return text ? <span className={cn("text-xs text-ink-muted", className)}>&nbsp;</span> : null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        tone === "breach" ? "text-coral" : tone === "warn" ? "text-sun-ink" : "text-ink-muted",
        className,
      )}
      data-sla={sla.kind}
    >
      <Clock aria-hidden className="size-3.5 shrink-0" /> {text}
    </span>
  );
}
