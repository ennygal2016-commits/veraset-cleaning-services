"use client";

import { usePathname } from "next/navigation";

import { isActivePath } from "@/lib/site";

/**
 * Returns a matcher for nav highlighting. `override` lets previews (e.g. /dev/layouts/*)
 * pretend to be on a given path.
 */
export function useActivePath(override?: string) {
  const pathname = usePathname() ?? "/";
  const current = override ?? pathname;
  return (href: string, exact = false) => (exact ? current === href : isActivePath(current, href));
}
