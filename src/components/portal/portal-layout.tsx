"use client";

import Link from "next/link";
import { CalendarPlus } from "lucide-react";

import { portalNav, type PortalNavItem } from "@/lib/site";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { SkipLink } from "@/components/shell/skip-link";
import { useActivePath } from "@/components/shell/use-active-path";
import { UserMenu, type ShellUser } from "@/components/shell/user-menu";

/** Client portal shell: white top bar with logo + account, and underlined top tabs (scroll on mobile). */
export function PortalLayout({
  children,
  user,
  activePath,
  nav = portalNav,
  toolbar,
}: {
  children: React.ReactNode;
  user: ShellUser;
  activePath?: string;
  /** Items the signed-in person may use (billing / quotes hidden without permission). */
  nav?: PortalNavItem[];
  /** Optional row under the tabs, e.g. the location switcher for multi-location accounts. */
  toolbar?: React.ReactNode;
}) {
  const isActive = useActivePath(activePath);

  return (
    <div className="flex min-h-dvh flex-col bg-ground">
      <SkipLink />
      <header className="sticky top-0 z-40 border-b border-line bg-surface">
        <div className="container-marketing flex min-h-[72px] items-center justify-between gap-4">
          <Logo href="/account" />
          <div className="flex items-center gap-2">
            <Button asChild size="sm" className="max-sm:hidden">
              <Link href="/book">
                <CalendarPlus /> Book a clean
              </Link>
            </Button>
            <Button asChild size="icon" aria-label="Book a clean" className="sm:hidden">
              <Link href="/book">
                <CalendarPlus />
              </Link>
            </Button>
            <UserMenu user={user} profileHref="/account/profile" />
          </div>
        </div>
        <nav aria-label="Account" className="container-marketing">
          <ul className="-mb-px flex [scrollbar-width:none] gap-6 overflow-x-auto">
            {nav.map((item) => {
              const active = isActive(item.href, item.exact);
              return (
                <li key={item.href} className="shrink-0">
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-12 items-center border-b-2 px-1 text-[15px] whitespace-nowrap transition-colors",
                      active
                        ? "border-green font-semibold text-ink"
                        : "border-transparent font-medium text-ink-2 hover:text-ink",
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {toolbar && (
          <div className="border-t border-line bg-ground/60">
            <div className="container-marketing py-2">{toolbar}</div>
          </div>
        )}
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="container-marketing w-full flex-1 py-8 outline-none sm:py-10"
      >
        {children}
      </main>
    </div>
  );
}
