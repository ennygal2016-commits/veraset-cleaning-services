import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "@radix-ui/react-slot";

import { cn } from "@/lib/utils";

/**
 * Pill buttons from the design canvas. Every size is at least 44px tall (WCAG target size).
 * primary = green pill · secondary = outline pill · ghost · destructive · sun (on ink surfaces) · link
 */
const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-pill font-semibold whitespace-nowrap outline-hidden transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green focus-visible:outline-solid disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
  {
    variants: {
      variant: {
        primary: "bg-green text-white hover:bg-green-dark",
        secondary:
          "border border-line-strong bg-surface text-ink hover:border-ink hover:bg-surface",
        ghost: "text-ink hover:bg-neutral-tint",
        destructive: "bg-coral text-white hover:bg-coral/90",
        sun: "bg-sun text-ink hover:bg-sun/85",
        "outline-on-ink": "border border-ink-line text-on-ink hover:bg-ink-hover",
        link: "min-h-0 rounded-sm px-0 text-green underline underline-offset-4 hover:text-green-dark",
      },
      size: {
        sm: "min-h-11 px-4 text-[15px]",
        md: "min-h-12 px-5 text-[15px]",
        lg: "min-h-[52px] px-[26px] text-base",
        icon: "size-11",
        "icon-sm": "size-11 [&_svg:not([class*='size-'])]:size-4",
      },
    },
    compoundVariants: [{ variant: "link", className: "min-h-0 px-0" }],
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      data-variant={variant ?? "primary"}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants, type ButtonProps };
