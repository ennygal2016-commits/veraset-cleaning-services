"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

type StepperProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Render the label inside a bordered row (booking wizard style). */
  framed?: boolean;
  className?: string;
};

/** +/- number control ("Bedrooms  (−) 2 (+)"). 44px round buttons; value announced politely. */
export function Stepper({
  label,
  value,
  onChange,
  min = 0,
  max = 99,
  step = 1,
  framed = true,
  className,
}: StepperProps) {
  const id = React.useId();
  const set = (next: number) => onChange(Math.min(max, Math.max(min, next)));

  return (
    <div
      role="group"
      aria-labelledby={id}
      className={cn(
        "flex items-center justify-between gap-4",
        framed && "rounded-option border border-line bg-surface py-3 pr-3 pl-[18px]",
        className,
      )}
    >
      <span id={id} className="text-base font-semibold text-ink">
        {label}
      </span>
      <div className="flex items-center gap-2">
        <StepButton
          label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => set(value - step)}
        >
          <Minus className="size-[18px]" />
        </StepButton>
        <output
          aria-live="polite"
          className="min-w-10 text-center font-display text-2xl font-bold text-ink tabular-nums"
        >
          {value}
        </output>
        <StepButton
          label={`Increase ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => set(value + step)}
        >
          <Plus className="size-[18px]" />
        </StepButton>
      </div>
    </div>
  );
}

function StepButton({
  label,
  children,
  ...props
}: React.ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      className="grid size-11 cursor-pointer place-items-center rounded-full border border-line-strong bg-surface text-ink outline-hidden transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-40"
      {...props}
    >
      {children}
    </button>
  );
}
