"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

type OptionCardProps = Omit<React.ComponentProps<"button">, "children"> & {
  title: string;
  description?: string;
  /** Right-aligned extra, e.g. "+$35" or "−10%". */
  meta?: string;
  icon?: LucideIcon;
  selected: boolean;
};

/**
 * Selectable card from the booking wizard ("Regular clean / Upkeep").
 * A toggle button: state is exposed with aria-pressed. Group several inside a
 * role="group" with an aria-label (or use radio semantics in the parent if single-select is enforced).
 */
export function OptionCard({
  title,
  description,
  meta,
  icon: Icon,
  selected,
  className,
  ...props
}: OptionCardProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-selected={selected || undefined}
      className={cn(
        "flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-option border bg-surface px-[18px] py-4 text-left transition-colors outline-none",
        "border-line-strong hover:border-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
        "data-[selected]:border-2 data-[selected]:border-green data-[selected]:bg-green-tint data-[selected]:px-[17px] data-[selected]:py-[15px]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {Icon && <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-green" />}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-base font-semibold text-ink">{title}</span>
        {description && <span className="text-[13px] text-ink-2">{description}</span>}
      </span>
      {meta && <span className="shrink-0 text-sm font-semibold text-green-dark">{meta}</span>}
    </button>
  );
}
