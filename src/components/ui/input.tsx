import * as React from "react";

import { cn } from "@/lib/utils";

/** Shared field styling: 48px tall, 12px radius, strong border, green focus. */
export const fieldClasses =
  "w-full min-w-0 rounded-input border border-line-strong bg-surface px-3.5 text-base text-ink transition-colors outline-hidden placeholder:text-ink-muted hover:border-ink-muted focus-visible:border-green focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-0 focus-visible:outline-green/30 disabled:cursor-not-allowed disabled:bg-neutral-tint disabled:opacity-70 aria-invalid:border-coral aria-invalid:focus-visible:outline-coral/30";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        fieldClasses,
        "min-h-12 file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-ink",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
