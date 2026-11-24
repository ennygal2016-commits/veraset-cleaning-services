import Link from "next/link";
import { CalendarCheck, Phone } from "lucide-react";

import { site } from "@/lib/site";
import { SkipLink } from "@/components/shell/skip-link";

import { ChatLauncher } from "./chat-launcher";
import { Analytics, ConsentBanner, ConsentPreflight } from "./consent";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/**
 * Public site shell: sticky header, footer, and (below 768px) a sticky bottom bar
 * with Call and Book, as required by PRD §4 "Global elements".
 */
export function MarketingLayout({
  children,
  activePath,
}: {
  children: React.ReactNode;
  activePath?: string;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-ground">
      <ConsentPreflight />
      <SkipLink />
      <SiteHeader activePath={activePath} />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <SiteFooter />
      <ConsentBanner />
      <ChatLauncher />
      <Analytics />
      <div aria-hidden className="h-[76px] md:hidden" />
      <nav
        aria-label="Quick actions"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 gap-3 border-t border-line bg-surface/95 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
      >
        <a
          href={site.phone.href}
          className="flex min-h-12 items-center justify-center gap-2 rounded-pill border border-line-strong bg-surface font-semibold text-ink"
        >
          <Phone aria-hidden className="size-[18px] text-green" /> Call
        </a>
        <Link
          href="/book"
          prefetch={false}
          className="flex min-h-12 items-center justify-center gap-2 rounded-pill bg-green font-semibold text-white"
        >
          <CalendarCheck aria-hidden className="size-[18px]" /> Book online
        </Link>
      </nav>
    </div>
  );
}
