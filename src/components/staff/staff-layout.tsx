"use client";

import Link from "next/link";
import {
  Bell,
  CalendarDays,
  CircleUser,
  Home,
  MessageSquare,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/ui/logo";
import { SkipLink } from "@/components/shell/skip-link";
import { useActivePath } from "@/components/shell/use-active-path";
import { usePathname } from "next/navigation";

export const staffTabs: { label: string; href: string; icon: LucideIcon; exact?: boolean }[] = [
  { label: "Today", href: "/staff", icon: Home, exact: true },
  { label: "Schedule", href: "/staff/schedule", icon: CalendarDays },
  { label: "Time & pay", href: "/staff/pay", icon: Wallet },
  { label: "Messages", href: "/staff/messages", icon: MessageSquare },
  { label: "Profile", href: "/staff/profile", icon: CircleUser },
];

/**
 * Cleaner PWA shell: compact top bar, scrollable content, fixed bottom tab bar
 * (thumb-reachable, 64px + safe area). On wide screens it renders as a centred phone-width column.
 */
const TITLES: [RegExp, string][] = [
  [/^\/staff\/jobs\//, "Visit"],
  [/^\/staff\/schedule/, "Schedule"],
  [/^\/staff\/(pay|time-off)/, "Time & pay"],
  [/^\/staff\/messages/, "Messages"],
  [/^\/staff\/profile/, "Profile"],
  [/^\/staff\/team/, "My team"],
  [/^\/staff\/supplies/, "Supplies"],
];

export function StaffLayout({
  children,
  title,
  unread = 0,
  activePath,
  status,
}: {
  children: React.ReactNode;
  /** Fixed title (dev previews); otherwise derived from the route. */
  title?: string;
  unread?: number;
  activePath?: string;
  /** Header slot, e.g. the sync indicator. */
  status?: React.ReactNode;
}) {
  const isActive = useActivePath(activePath);
  const path = usePathname() ?? "";
  const heading = title ?? TITLES.find(([re]) => re.test(path))?.[1] ?? "Today";

  return (
    <div className="min-h-dvh bg-admin-ground">
      <div className="relative mx-auto flex min-h-dvh max-w-[480px] flex-col bg-ground sm:border-x sm:border-line">
        <SkipLink />
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <LogoMark size="sm" />
            <h1 className="font-display text-xl font-bold text-ink">{heading}</h1>
          </div>
          <div className="flex items-center gap-1">
            {status}
            <Button asChild variant="ghost" size="icon" className="relative">
              <Link
                href="/staff/messages"
                aria-label={unread ? `Messages, ${unread} unread` : "Messages"}
              >
                <Bell className="size-[22px]" />
                {unread > 0 && (
                  <span
                    aria-hidden
                    className="absolute top-2 right-2 size-2.5 rounded-full bg-coral ring-2 ring-surface"
                  />
                )}
              </Link>
            </Button>
          </div>
        </header>

        <main id="main" tabIndex={-1} className="flex-1 px-4 pt-5 pb-28 outline-none">
          {children}
        </main>

        <nav
          aria-label="Staff app"
          className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-[480px] border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
        >
          <ul className="grid grid-cols-5">
            {staffTabs.map(({ label, href, icon: Icon, exact }) => {
              const active = isActive(href, exact);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors",
                      active ? "text-green" : "text-ink-muted hover:text-ink",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-7 w-12 place-items-center rounded-pill transition-colors",
                        active && "bg-green-tint",
                      )}
                    >
                      <Icon aria-hidden className="size-[22px]" strokeWidth={active ? 2.25 : 2} />
                    </span>
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
