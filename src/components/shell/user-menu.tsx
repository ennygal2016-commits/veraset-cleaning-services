"use client";

import Link from "next/link";
import { ChevronDown, LogOut, Settings, User } from "lucide-react";

import { cn } from "@/lib/utils";
import { logoutAction } from "@/server/auth/actions";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type ShellUser = {
  name: string;
  email: string;
  role?: string;
  /** Permission keys — filters admin navigation. Omitted in /dev previews (shows everything). */
  permissions?: readonly string[];
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/** Avatar button + account menu. Sign-out is wired in Phase 4. */
export function UserMenu({
  user,
  profileHref,
  onInk = false,
  showName = false,
}: {
  user: ShellUser;
  profileHref: string;
  onInk?: boolean;
  showName?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-pill p-1 text-left outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green focus-visible:outline-solid",
          onInk ? "hover:bg-ink-hover" : "hover:bg-neutral-tint",
          showName && "w-full pr-3",
        )}
      >
        <Avatar size="sm" tone={onInk ? "sun" : "green"} aria-hidden>
          <AvatarFallback>{initials(user.name)}</AvatarFallback>
        </Avatar>
        {!showName && <span className="sr-only">Account menu for {user.name}</span>}
        {showName && (
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              className={cn("truncate text-sm font-semibold", onInk ? "text-on-ink" : "text-ink")}
            >
              {user.name}
            </span>
            {user.role && (
              <span
                className={cn("truncate text-xs", onInk ? "text-on-ink-muted" : "text-ink-muted")}
              >
                {user.role}
              </span>
            )}
          </span>
        )}
        <ChevronDown
          aria-hidden
          className={cn("size-4", onInk ? "text-on-ink-muted" : "text-ink-muted")}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="tracking-normal normal-case">
          <span className="block text-sm font-semibold text-ink">{user.name}</span>
          <span className="block text-xs font-normal text-ink-muted">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={profileHref}>
            <User /> Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={`${profileHref}#notifications`}>
            <Settings /> Notification settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form action={logoutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut /> Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
