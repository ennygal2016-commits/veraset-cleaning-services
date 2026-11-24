import Link from "next/link";

import { cn } from "@/lib/utils";

type LogoProps = {
  /** "light" = ink wordmark for light backgrounds; "dark" = white wordmark on ink. */
  variant?: "light" | "dark";
  size?: "sm" | "md";
  /** Hide the wordmark (icon only, e.g. collapsed rail). */
  markOnly?: boolean;
  href?: string;
  className?: string;
};

/** Sparkle mark (sun on a green rounded square) + "Veraset" wordmark. */
export function Logo({ variant = "light", size = "md", markOnly, href, className }: LogoProps) {
  const content = (
    <>
      <LogoMark size={size} />
      <span
        className={cn(
          "font-display font-bold tracking-[-0.02em]",
          size === "md" ? "text-[22px]" : "text-lg",
          variant === "dark" ? "text-on-ink" : "text-ink",
          markOnly && "sr-only",
        )}
      >
        Veraset
      </span>
    </>
  );
  const classes = cn("inline-flex items-center gap-2.5", className);

  if (href) {
    return (
      <Link
        href={href}
        className={cn(classes, "min-h-11 rounded-lg")}
        aria-label="Veraset Cleaning Services home"
      >
        {content}
      </Link>
    );
  }
  return <span className={classes}>{content}</span>;
}

export function LogoMark({ size = "md", className }: { size?: "sm" | "md"; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center bg-green",
        size === "md" ? "size-[38px] rounded-xl" : "size-8 rounded-[10px]",
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        className={cn("fill-sun", size === "md" ? "size-[22px]" : "size-[18px]")}
        focusable="false"
      >
        <path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z" />
        <circle cx="19" cy="19" r="2.2" />
      </svg>
    </span>
  );
}
