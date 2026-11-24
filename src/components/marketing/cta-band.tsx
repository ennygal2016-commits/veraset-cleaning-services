import Link from "next/link";

import { site } from "@/lib/site";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** Closing call to action. "sun" = yellow band (home), "green" = service pages. */
export function CtaBand({
  title,
  text,
  tone = "sun",
  primary = { label: "Book online", href: "/book" },
  showCall = true,
}: {
  title: string;
  text?: string | null;
  tone?: "sun" | "green";
  primary?: { label: string; href: string };
  showCall?: boolean;
}) {
  const sun = tone === "sun";
  return (
    <section aria-labelledby="cta-title" className="section-y !pt-0">
      <div className="container-marketing">
        <div
          className={cn(
            "relative flex flex-wrap items-center justify-between gap-8 overflow-hidden rounded-card px-7 py-12 sm:px-14",
            sun ? "bg-sun text-ink" : "bg-green text-white",
          )}
        >
          {sun && (
            <div
              aria-hidden
              className="absolute -top-28 -right-16 size-80 rounded-full bg-surface/25"
            />
          )}
          <div className="relative flex max-w-2xl flex-col gap-3">
            <h2
              id="cta-title"
              className="font-display text-[32px] leading-tight font-bold sm:text-[44px]"
            >
              {title}
            </h2>
            {text && <p className={cn("text-lg", sun ? "text-ink-2" : "text-white")}>{text}</p>}
          </div>
          <div className="relative flex flex-wrap gap-3">
            <Button
              asChild
              size="lg"
              className={sun ? "bg-ink text-on-ink hover:bg-ink-hover" : ""}
              variant={sun ? "primary" : "sun"}
            >
              <Link
                href={primary.href}
                prefetch={primary.href.startsWith("/book") ? false : undefined}
              >
                {primary.label}
              </Link>
            </Button>
            {showCall && (
              <Button
                asChild
                size="lg"
                variant="secondary"
                className={sun ? "border-ink bg-transparent hover:bg-surface/30" : "hidden"}
              >
                <a href={site.phone.href}>Call {site.phone.display}</a>
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
