import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "@radix-ui/react-slot";

import { cn } from "@/lib/utils";

/** Small pill labels ("Confirmed", "Most popular", "Sample pricing"). For statuses use StatusChip. */
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 rounded-pill border border-transparent px-2.5 py-1 text-xs font-semibold whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        green: "bg-green-tint text-green-dark",
        solid: "bg-green text-white",
        sun: "bg-sun text-ink",
        "sun-tint": "bg-sun-tint text-sun-ink",
        coral: "bg-coral-tint text-coral",
        blue: "bg-blue-tint text-blue",
        neutral: "bg-neutral-tint text-ink-2",
        outline: "border-line-strong bg-surface text-ink",
        "outline-on-ink": "border-ink-line text-on-ink",
      },
    },
    defaultVariants: { variant: "green" },
  },
);

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "span";
  return (
    <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
