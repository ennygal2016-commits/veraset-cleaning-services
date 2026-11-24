"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Menu, Phone } from "lucide-react";

import { cn } from "@/lib/utils";
import { marketingNav, site } from "@/lib/site";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { useActivePath } from "@/components/shell/use-active-path";

// Drawer code loads on first tap (keeps Radix Dialog out of the initial bundle).
const MobileMenuSheet = dynamic(() => import("./mobile-menu"), { ssr: false });

/** Sticky site header (design: "Component — Site header", 80px). Collapses to a drawer below 1024px. */
export function SiteHeader({ activePath }: { activePath?: string }) {
  const isActive = useActivePath(activePath);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ground/92 backdrop-blur-md">
      <div className="container-marketing flex min-h-20 items-center justify-between gap-x-7 gap-y-3 py-3.5">
        <Logo href="/" />

        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-[26px]">
            {marketingNav.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center border-b-2 border-transparent px-1 text-[15px] font-medium text-ink transition-colors hover:text-green",
                    "aria-[current=page]:border-green",
                  )}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2.5">
          <a
            href={site.phone.href}
            className="hidden min-h-11 items-center gap-2 rounded-lg px-2 text-[15px] font-semibold text-ink hover:text-green sm:flex"
          >
            <Phone aria-hidden className="size-[18px] text-green" />
            {site.phone.display}
          </a>
          <Button asChild variant="secondary" size="sm" className="hidden px-3.5 lg:inline-flex">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild size="sm" className="px-[18px]">
            <Link href="/book" prefetch={false}>
              Book now
            </Link>
          </Button>
          <MobileMenu isActive={isActive} />
        </div>
      </div>
    </header>
  );
}

function MobileMenu({ isActive }: { isActive: (href: string) => boolean }) {
  const [open, setOpen] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={buttonRef}
        variant="ghost"
        size="icon"
        aria-label="Open menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="lg:hidden"
        onClick={() => {
          setLoaded(true);
          setOpen(true);
        }}
      >
        <Menu className="size-6" />
      </Button>
      {loaded && (
        <MobileMenuSheet
          open={open}
          onOpenChange={setOpen}
          isActive={isActive}
          onClosed={() => buttonRef.current?.focus()}
        />
      )}
    </>
  );
}
