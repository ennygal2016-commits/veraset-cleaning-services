"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin/settings/notifications", label: "Templates" },
  { href: "/admin/settings/notifications/log", label: "Delivery log" },
  { href: "/admin/settings/webhooks", label: "Webhooks" },
];

export function NotificationTabs() {
  const path = usePathname();
  return (
    <nav
      aria-label="Notification settings"
      className="flex gap-1 overflow-x-auto border-b border-line"
    >
      {TABS.map((t) => {
        const active =
          t.href === "/admin/settings/notifications"
            ? path === t.href || (path.startsWith(`${t.href}/`) && !path.endsWith("/log"))
            : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center border-b-2 px-4 text-[15px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green",
              active ? "border-green text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
