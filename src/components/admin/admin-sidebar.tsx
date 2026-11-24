"use client";

import Link from "next/link";

import { cn } from "@/lib/utils";
import { Logo } from "@/components/ui/logo";
import { useActivePath } from "@/components/shell/use-active-path";
import { UserMenu, type ShellUser } from "@/components/shell/user-menu";

import { navFor, type AdminBadgeKey } from "./admin-nav";

/** Sidebar contents (used by the fixed desktop rail and the mobile drawer). */
export function AdminSidebarNav({
  user,
  activePath,
  onNavigate,
  badges,
}: {
  user: ShellUser;
  activePath?: string;
  onNavigate?: () => void;
  badges?: Partial<Record<AdminBadgeKey, number>>;
}) {
  const isActive = useActivePath(activePath);

  return (
    <div className="flex h-full flex-col bg-ink text-on-ink">
      <div className="flex min-h-16 items-center px-5">
        <Logo variant="dark" size="sm" href="/admin" />
      </div>
      <nav
        aria-label="Admin"
        className="flex-1 [scrollbar-color:var(--ink-line)_transparent] overflow-y-auto px-3 pb-4"
      >
        {navFor(user.permissions).map((group) => (
          <div key={group.label} className="mt-5 first:mt-2">
            <h2 className="mb-1.5 px-3 font-sans text-[11px] font-semibold tracking-[0.08em] text-on-ink-muted uppercase">
              {group.label}
            </h2>
            <ul className="flex flex-col gap-0.5">
              {group.items.map(({ label, href, icon: Icon, badge: badgeKey }) => {
                const active = isActive(href, href === "/admin");
                const badge = badgeKey ? (badges?.[badgeKey] ?? 0) : 0;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors",
                        "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sun",
                        active
                          ? "bg-ink-hover text-on-ink before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-pill before:bg-sun"
                          : "text-on-ink-muted hover:bg-ink-hover hover:text-on-ink",
                      )}
                    >
                      <Icon
                        aria-hidden
                        className={cn("size-[18px] shrink-0", active && "text-sun")}
                      />
                      <span className="flex-1 truncate">{label}</span>
                      {badge > 0 ? (
                        <span className="rounded-pill bg-sun px-2 py-0.5 text-[11px] font-bold text-ink">
                          {badge > 99 ? "99+" : badge}
                          <span className="sr-only">
                            {" "}
                            {badgeKey === "newLeads" ? "new leads" : "open tickets"}
                          </span>
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-ink-line p-3">
        <UserMenu user={user} profileHref="/admin/profile" onInk showName />
      </div>
    </div>
  );
}
