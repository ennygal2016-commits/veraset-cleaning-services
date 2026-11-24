/**
 * Pure authorisation helpers (no I/O) — safe for middleware, server code and unit tests.
 * The I/O wrappers (getCurrentUser, requirePermission) live in ./current-user.ts.
 */
import type { Permission } from "./permissions";

export type AuthUser = {
  id: string;
  email: string;
  name: string | null;
  roles: string[];
  permissions: ReadonlySet<Permission>;
  requires2fa: boolean;
  mfaEnrolled: boolean;
};

/** Does the user hold this permission? Null/anonymous users hold nothing. */
export function can(
  user: Pick<AuthUser, "permissions"> | null | undefined,
  permission: Permission,
): boolean {
  return !!user && user.permissions.has(permission);
}

export function canAny(
  user: Pick<AuthUser, "permissions"> | null | undefined,
  permissions: Permission[],
): boolean {
  return permissions.some((p) => can(user, p));
}

export function canAll(
  user: Pick<AuthUser, "permissions"> | null | undefined,
  permissions: Permission[],
): boolean {
  return permissions.every((p) => can(user, p));
}

/** Route areas and the permission each requires. */
export const AREAS = [
  { prefix: "/admin", permission: "admin.access" },
  { prefix: "/staff", permission: "staffapp.access" },
  { prefix: "/account", permission: "portal.access" },
] as const satisfies readonly { prefix: string; permission: Permission }[];

export function areaFor(pathname: string) {
  return AREAS.find((a) => pathname === a.prefix || pathname.startsWith(`${a.prefix}/`)) ?? null;
}

/**
 * Where a user lands after sign-in: CLIENT → /account, CLEANER/TEAM_LEAD → /staff, everyone else → /admin.
 * Expressed through area permissions so custom roles route correctly too.
 */
export function homeFor(user: Pick<AuthUser, "permissions">): string {
  if (can(user, "admin.access")) return "/admin";
  if (can(user, "staffapp.access")) return "/staff";
  if (can(user, "portal.access")) return "/account";
  return "/access-denied";
}

/**
 * Validate a post-login callback URL: same-origin relative path only (blocks open redirects),
 * never back to auth pages, and only into an area the user may enter.
 */
export function safeCallbackUrl(
  raw: string | null | undefined,
  user: Pick<AuthUser, "permissions">,
): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  let url: URL;
  try {
    url = new URL(raw, "http://internal.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "http://internal.invalid") return null;
  if (/^\/(login|logout|forgot-password|reset-password|api\/auth)(\/|$)/.test(url.pathname))
    return null;
  const area = areaFor(url.pathname);
  if (area && !can(user, area.permission)) return null;
  return url.pathname + url.search + url.hash;
}
