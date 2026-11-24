import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

import { cn } from "@/lib/utils";

type StatCardProps = {
  label: string;
  value: string;
  /** Percentage change vs. the comparison period, e.g. 12.5 or -3. */
  delta?: number;
  /** Comparison label, e.g. "vs last week". */
  deltaLabel?: string;
  /** Set when a decrease is good (e.g. late arrivals, churn). Flips the colours. */
  inverse?: boolean;
  /** "%" (default) or "" for absolute deltas such as rating points. */
  deltaSuffix?: string;
  /** Small line under the value, e.g. "12 ratings". */
  hint?: string;
  icon?: LucideIcon;
  className?: string;
};

/** KPI tile for dashboards: label, big value, and a coloured up/down delta. */
export function StatCard({
  label,
  value,
  delta,
  deltaLabel,
  inverse,
  deltaSuffix = "%",
  hint,
  icon: Icon,
  className,
}: StatCardProps) {
  const direction = delta === undefined || delta === 0 ? "flat" : delta > 0 ? "up" : "down";
  const good = direction === "flat" ? null : (direction === "up") !== Boolean(inverse);
  const DeltaIcon =
    direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : Minus;
  const formatted =
    delta === undefined
      ? null
      : `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta).toLocaleString("en-CA", { maximumFractionDigits: 1 })}${deltaSuffix}`;

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5 shadow-card",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-ink-2">{label}</p>
        {Icon && (
          <span
            className="grid size-9 place-items-center rounded-lg bg-green-tint text-green"
            aria-hidden
          >
            <Icon className="size-[18px]" />
          </span>
        )}
      </div>
      <p className="font-display text-[32px] leading-none font-bold text-ink">{value}</p>
      {hint && <p className="-mt-1 text-[13px] text-ink-muted">{hint}</p>}
      {formatted && (
        <p className="flex flex-wrap items-center gap-1.5 text-[13px]">
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-pill px-2 py-0.5 font-semibold",
              good === null && "bg-neutral-tint text-ink-2",
              good === true && "bg-green-tint text-green-dark",
              good === false && "bg-coral-tint text-coral",
            )}
          >
            <DeltaIcon aria-hidden className="size-3.5" />
            <span className="sr-only">
              {direction === "up" ? "Up" : direction === "down" ? "Down" : "No change"}
            </span>
            {formatted}
          </span>
          {deltaLabel && <span className="text-ink-muted">{deltaLabel}</span>}
        </p>
      )}
    </div>
  );
}
