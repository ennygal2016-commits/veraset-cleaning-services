"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

/** Top-level Staff & HR sections. */
export function StaffSections({
  pendingTimeOff,
  applicants,
  unreadMessages = 0,
}: {
  pendingTimeOff: number;
  applicants: number;
  unreadMessages?: number;
}) {
  const path = usePathname();
  const items = [
    ["/admin/staff", "Directory", 0],
    ["/admin/staff/hiring", "Hiring", applicants],
    ["/admin/staff/time-off", "Time off", pendingTimeOff],
    ["/admin/staff/messages", "Messages", unreadMessages],
    ["/admin/staff/announcements", "Announcements", 0],
  ] as const;
  const current = (href: string) =>
    href === "/admin/staff" ? path === href : path?.startsWith(href);
  return (
    <nav aria-label="Staff & HR sections" className="border-b border-line">
      <ul className="flex gap-1 overflow-x-auto">
        {items.map(([href, label, n]) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={current(href) ? "page" : undefined}
              className={cn(
                "inline-flex min-h-12 items-center gap-1.5 border-b-2 px-3 text-[15px] font-semibold",
                current(href)
                  ? "border-green text-ink"
                  : "border-transparent text-ink-2 hover:text-ink",
              )}
            >
              {label}
              {n ? (
                <span className="rounded-pill bg-coral-tint px-1.5 text-xs text-coral">{n}</span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const TABS = [
  ["", "Profile"],
  ["/documents", "Documents"],
  ["/availability", "Availability & time off"],
  ["/pay", "Pay"],
  ["/checklists", "On/offboarding"],
  ["/performance", "Performance"],
] as const;

export function StaffTabs({ staffId }: { staffId: string }) {
  const path = usePathname();
  const base = `/admin/staff/${staffId}`;
  return (
    <nav aria-label="Staff profile sections" className="-mx-1 overflow-x-auto border-b border-line">
      <ul className="flex min-w-max gap-1 px-1">
        {TABS.map(([seg, label]) => (
          <li key={seg}>
            <Link
              href={`${base}${seg}`}
              aria-current={path === `${base}${seg}` ? "page" : undefined}
              className={cn(
                "inline-flex min-h-12 items-center border-b-2 px-3 text-[15px] font-semibold",
                path === `${base}${seg}`
                  ? "border-green text-ink"
                  : "border-transparent text-ink-2 hover:text-ink",
              )}
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
