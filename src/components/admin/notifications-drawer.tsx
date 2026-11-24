"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { markNotificationsReadAction, notificationsAction } from "@/server/actions/admin";

type Item = Awaited<ReturnType<typeof notificationsAction>>["items"][number];

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
};

/** Bell + drawer of in-app notifications: open one to mark it read and go to its record. */
export function NotificationsDrawer({ initialUnread }: { initialUnread: number }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<Item[] | null>(null);
  const [unread, setUnread] = React.useState(initialUnread);
  React.useEffect(() => setUnread(initialUnread), [initialUnread]);

  const load = React.useCallback(async () => {
    const r = await notificationsAction();
    setItems(r.items);
    setUnread(r.unread);
  }, []);
  React.useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const markAll = async () => {
    const r = await markNotificationsReadAction("all");
    setUnread(r.unread);
    setItems(
      (list) => list?.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) ?? null,
    );
    router.refresh();
  };
  const openItem = async (n: Item) => {
    if (!n.readAt) {
      const r = await markNotificationsReadAction([n.id]);
      setUnread(r.unread);
      setItems(
        (list) =>
          list?.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)) ??
          null,
      );
    }
    if (n.href) {
      setOpen(false);
      router.push(n.href);
    }
  };

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Bell className="size-[22px]" />
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute top-1.5 right-1.5 flex min-w-[18px] items-center justify-center rounded-pill bg-coral px-1 text-[10px] leading-[18px] font-bold text-white ring-2 ring-surface"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b border-line p-5">
            <SheetTitle className="font-display text-xl">Notifications</SheetTitle>
            <SheetDescription>
              {unread ? `${unread} unread` : "You're all caught up."}
            </SheetDescription>
            {unread > 0 && (
              <Button size="sm" variant="secondary" className="mt-2 self-start" onClick={markAll}>
                <CheckCheck /> Mark all as read
              </Button>
            )}
          </SheetHeader>
          <ul className="flex-1 divide-y divide-line overflow-y-auto" aria-busy={items === null}>
            {items === null && <li className="p-5 text-ink-muted">Loading…</li>}
            {items?.length === 0 && (
              <li className="p-5 text-ink-2">
                No notifications yet. New leads, tickets and signed quotes appear here.
              </li>
            )}
            {items?.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => openItem(n)}
                  className={cn(
                    "flex min-h-11 w-full cursor-pointer gap-3 px-5 py-4 text-left hover:bg-admin-ground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-green",
                    !n.readAt && "bg-green-tint/40",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 size-2.5 shrink-0 rounded-full",
                      n.readAt ? "bg-transparent" : "bg-green",
                    )}
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className={cn("text-[15px] text-ink", !n.readAt && "font-semibold")}>
                      {n.subject}
                      {!n.readAt && <span className="sr-only"> (unread)</span>}
                    </span>
                    <span className="line-clamp-2 text-sm text-ink-2">{n.body}</span>
                    <span className="text-xs text-ink-muted">{ago(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}
