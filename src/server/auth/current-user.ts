import "server-only";

import { cookies } from "next/headers";
import { forbidden, redirect, unauthorized } from "next/navigation";
import { cache } from "react";

import { logAudit } from "@/server/services/audit";

import { can, canAny, type AuthUser } from "./can";
import type { Permission } from "./permissions";
import { requestContext } from "./request-context";
import { loadSession, readSessionToken, type LoadedSession } from "./session";
import { evaluateSession } from "./session-policy";

/**
 * The current request's session (once per request via React cache). Returns the session even
 * when 2FA is still pending — callers that need a fully signed-in user use getCurrentUser().
 */
export const getCurrentSession = cache(
  async (): Promise<(LoadedSession & { state: ReturnType<typeof evaluateSession> }) | null> => {
    const token = readSessionToken(await cookies());
    if (!token) return null;
    const loaded = await loadSession(token);
    if (!loaded) return null;
    const state = evaluateSession(loaded.session, {
      isAdmin: loaded.user.permissions.has("admin.access"),
      requires2fa: loaded.user.requires2fa,
      mfaEnrolled: loaded.user.mfaEnrolled,
    });
    if (state === "expired" || state === "idle") return null;
    return { ...loaded, state };
  },
);

/** Fully signed-in user (2FA satisfied), or null. */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const s = await getCurrentSession();
  return s?.state === "valid" ? s.user : null;
});

/** Pages / layouts / server actions: signed-in user or redirect to /login. */
export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

type RequireOptions = {
  /** Route handlers: answer 401 instead of redirecting to /login. */
  api?: boolean;
  /** What was being accessed, for the audit entry (e.g. "/admin/settings" or "Invoice:123"). */
  resource?: string;
};

async function deny(user: AuthUser, permission: string, resource?: string): Promise<never> {
  const { ip, userAgent } = await requestContext();
  await logAudit({
    actor: { id: user.id },
    action: "PERMISSION_DENIED",
    entity: "Permission",
    entityId: null,
    reason: `${permission}${resource ? ` @ ${resource}` : ""}`,
    ip,
    userAgent,
  });
  forbidden(); // renders app/forbidden.tsx with HTTP 403
}

/**
 * Guard for server components, server actions and route handlers:
 *   const user = await requirePermission("clients.edit");
 * Unauthenticated → /login (or 401 with { api: true}); missing permission → audited 403.
 */
export async function requirePermission(
  permission: Permission,
  opts: RequireOptions = {},
): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) {
    if (opts.api) unauthorized();
    redirect("/login");
  }
  if (!can(user, permission)) await deny(user, permission, opts.resource);
  return user;
}

export async function requireAnyPermission(
  permissions: Permission[],
  opts: RequireOptions = {},
): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) {
    if (opts.api) unauthorized();
    redirect("/login");
  }
  if (!canAny(user, permissions)) await deny(user, permissions.join("|"), opts.resource);
  return user;
}

export { can, canAny };
