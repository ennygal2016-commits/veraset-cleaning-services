"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Menu, Plus } from "lucide-react";

import { NEW_BOOKING_EVENT } from "@/lib/admin-events";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SkipLink } from "@/components/shell/skip-link";
import type { ShellUser } from "@/components/shell/user-menu";

import type { AdminBadgeKey } from "./admin-nav";
import { AdminSidebarNav } from "./admin-sidebar";
import { CommandMenu } from "./command-menu";
import { NotificationsDrawer } from "./notifications-drawer";

// Loaded on first open: keeps the booking form out of every admin page's initial bundle.
const AdminBookingSheet = dynamic(
  () => import("./admin-booking-sheet").then((m) => m.AdminBookingSheet),
  { ssr: false },
);

type AdminLayoutProps = {
  children: React.ReactNode;
  user: ShellUser;
  /** Today's date, pre-formatted on the server in America/Toronto (avoids hydration mismatch). */
  today: string;
  unreadNotifications?: number;
  activePath?: string;
  /** Live sidebar counts (new leads, open tickets). */
  badges?: Partial<Record<AdminBadgeKey, number>>;
  /** Show "+ New booking" (jobs.edit). */
  canBook?: boolean;
};

/**
 * Back-office shell: 248px ink sidebar (fixed ≥1024px, drawer below), white top bar with
 * ⌘K search, date, notifications and "+ New booking", on the light admin canvas.
 */
export function AdminLayout({
  children,
  user,
  today,
  unreadNotifications = 0,
  activePath,
  badges,
  canBook = true,
}: AdminLayoutProps) {
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [bookingOpen, setBookingOpen] = React.useState(false);
  const [bookingMounted, setBookingMounted] = React.useState(false);
  const [bookingClientId, setBookingClientId] = React.useState<string | null>(null);
  const openBooking = () => {
    setBookingMounted(true);
    setBookingOpen(true);
  };
  // "+ Book job" elsewhere (e.g. a client profile) opens the sheet for that client.
  React.useEffect(() => {
    const onBook = (e: Event) => {
      if (!canBook) return;
      setBookingClientId((e as CustomEvent<{ clientId?: string }>).detail?.clientId ?? null);
      setBookingMounted(true);
      setBookingOpen(true);
    };
    window.addEventListener(NEW_BOOKING_EVENT, onBook);
    return () => window.removeEventListener(NEW_BOOKING_EVENT, onBook);
  }, [canBook]);

  return (
    <div className="min-h-dvh bg-admin-ground">
      <SkipLink />
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] lg:block">
        <AdminSidebarNav user={user} activePath={activePath} badges={badges} />
      </aside>

      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="left" className="w-[280px] max-w-[85%] gap-0 border-0 bg-ink p-0">
          <SheetTitle className="sr-only">Admin navigation</SheetTitle>
          <AdminSidebarNav
            user={user}
            activePath={activePath}
            badges={badges}
            onNavigate={() => setDrawerOpen(false)}
          />
        </SheetContent>
      </Sheet>

      <div className="flex min-h-dvh flex-col lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex min-h-16 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="-ml-2 lg:hidden"
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <Menu className="size-6" />
          </Button>
          <CommandMenu
            permissions={user.permissions}
            className="max-w-md min-w-0 flex-1"
            onNewBooking={canBook ? openBooking : undefined}
          />
          <div className="ml-auto flex items-center gap-1.5 sm:gap-3">
            <p className="hidden text-sm font-medium whitespace-nowrap text-ink-2 md:block">
              {today}
            </p>
            <NotificationsDrawer initialUnread={unreadNotifications} />
            {canBook && (
              <Button
                size="sm"
                className="max-sm:size-11 max-sm:px-0"
                onClick={openBooking}
                aria-label="New booking"
              >
                <Plus className="size-5" />
                <span className="max-sm:hidden">New booking</span>
              </Button>
            )}
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
        {bookingMounted && (
          <AdminBookingSheet
            open={bookingOpen}
            onOpenChange={setBookingOpen}
            initialClientId={bookingClientId}
          />
        )}
      </div>
    </div>
  );
}
