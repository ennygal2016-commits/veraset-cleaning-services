import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * Card. `marketing` = 20px radius, white, hairline border (design canvas cards).
 * `admin` = 16px radius. `soft` = ground-coloured fill (how-it-works / reviews tiles).
 * `ink` = dark surface (booking summary, "For businesses").
 */
const cardVariants = cva("flex flex-col gap-5 border text-ink", {
  variants: {
    variant: {
      marketing: "rounded-card border-line bg-surface shadow-card",
      admin: "rounded-card-admin border-line bg-surface shadow-card",
      soft: "rounded-card border-transparent bg-ground",
      ink: "rounded-card border-transparent bg-ink text-on-ink",
      sun: "rounded-card border-sun/40 bg-sun-tint",
    },
    padding: { none: "", md: "p-6", lg: "p-7 sm:p-10" },
  },
  defaultVariants: { variant: "marketing", padding: "md" },
});

function Card({
  className,
  variant,
  padding,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof cardVariants>) {
  return (
    <div
      data-slot="card"
      className={cn(cardVariants({ variant, padding }), className)}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "grid auto-rows-min items-start gap-1.5 has-data-[slot=card-action]:grid-cols-[1fr_auto]",
        className,
      )}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<"h3">) {
  return (
    <h3
      data-slot="card-title"
      className={cn("font-display text-xl leading-tight font-bold", className)}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="card-description"
      className={cn(
        "text-[15px] leading-relaxed text-ink-2 [.bg-ink_&]:text-on-ink-muted",
        className,
      )}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn("col-start-2 row-span-2 row-start-1 self-start justify-self-end", className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-content" className={className} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex flex-wrap items-center gap-3", className)}
      {...props}
    />
  );
}

export {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  cardVariants,
};
