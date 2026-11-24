"use client";

import Link from "next/link";
import { Phone } from "lucide-react";

import { marketingNav, site } from "@/lib/site";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/**
 * Mobile navigation drawer. Loaded on demand (first tap of the menu button) so the Radix Dialog
 * code isn't part of every marketing page's initial JavaScript.
 */
export default function MobileMenuSheet({
  open,
  onOpenChange,
  isActive,
  onClosed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isActive: (href: string) => boolean;
  /** Return focus to the menu button (there's no Radix Trigger to do it for us). */
  onClosed: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-[88%] max-w-sm"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onClosed();
        }}
      >
        <SheetHeader>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <Logo />
        </SheetHeader>
        <nav aria-label="Main" className="px-3">
          <ul className="flex flex-col">
            {marketingNav.map((item) => (
              <li key={item.href}>
                <SheetClose asChild>
                  <Link
                    href={item.href}
                    aria-current={isActive(item.href) ? "page" : undefined}
                    className="flex min-h-12 items-center rounded-xl px-3 text-lg font-medium text-ink hover:bg-ground aria-[current=page]:bg-green-tint aria-[current=page]:font-semibold"
                  >
                    {item.label}
                  </Link>
                </SheetClose>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-auto flex flex-col gap-3 border-t border-line p-6">
          <Button asChild variant="secondary" size="lg">
            <a href={site.phone.href}>
              <Phone /> {site.phone.display}
            </a>
          </Button>
          <Button asChild variant="secondary" size="lg">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild size="lg">
            <Link href="/book" prefetch={false}>
              Book now
            </Link>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
