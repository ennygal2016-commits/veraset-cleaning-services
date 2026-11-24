import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

/**
 * 404 for every route (notFound() and unknown URLs, including invalid pay/unsubscribe links).
 * Static like forbidden.tsx: boundary fallbacks are serialised into every route's RSC tree.
 */
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col bg-ground px-5 py-8 sm:px-10">
      <header>
        <Logo href="/" />
      </header>
      <main id="main" className="flex flex-1 items-center justify-center">
        <div className="flex max-w-md flex-col items-center gap-5 text-center">
          <span
            className="grid size-16 place-items-center rounded-2xl bg-green-tint text-green"
            aria-hidden
          >
            <SearchX className="size-8" />
          </span>
          <p className="eyebrow text-green-dark">Error 404</p>
          <h1 className="font-display text-4xl font-bold text-ink">We can&apos;t find that page</h1>
          <p className="text-[17px] text-ink-2">
            The link may be old or mistyped. Payment and unsubscribe links from our emails expire —
            ask us for a new one if you need it.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild size="lg">
              <Link href="/">Go to the home page</Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/contact">Contact us</Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
