/**
 * Database sessions shared with Auth.js. Password logins create rows here directly; magic-link
 * logins are created by Auth.js through the Prisma adapter. Both use the same table and cookie,
 * so every sign-in method ends up with the same kind of session.
 *
 * No "server-only" import: Node-runtime middleware uses this module.
 */
import { randomBytes } from "node:crypto";

import { db } from "@/server/db/client";

import type { AuthUser } from "./can";
import { isPermission, type Permission } from "./permissions";
import { ADMIN_SESSION_MAX_AGE_S, DEFAULT_SESSION_MAX_AGE_S } from "./session-policy";

/** Same names Auth.js v5 uses, so its handlers (sign-out, magic link) and ours agree. */
export const SESSION_COOKIE = "authjs.session-token";
export const SECURE_SESSION_COOKIE = "__Secure-authjs.session-token";
export const sessionCookieName = () =>
  process.env.NODE_ENV === "production" ? SECURE_SESSION_COOKIE : SESSION_COOKIE;

type CookieReader = { get(name: string): { value: string } | undefined };
export const readSessionToken = (cookies: CookieReader) =>
  cookies.get(SECURE_SESSION_COOKIE)?.value ?? cookies.get(SESSION_COOKIE)?.value ?? null;

export const sessionCookieOptions = (expires: Date) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  expires,
});

const userInclude = {
  roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
} as const;

export function toAuthUser(user: {
  id: string;
  email: string;
  name: string | null;
  twoFactorEnabledAt: Date | null;
  mfaRequired?: boolean;
  roles: {
    role: { key: string; requires2fa: boolean; permissions: { permission: { key: string } }[] };
  }[];
}): AuthUser {
  const permissions = new Set<Permission>();
  for (const { role } of user.roles)
    for (const { permission } of role.permissions)
      if (isPermission(permission.key)) permissions.add(permission.key);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roles: user.roles.map((r) => r.role.key),
    permissions,
    requires2fa: !!user.mfaRequired || user.roles.some((r) => r.role.requires2fa),
    mfaEnrolled: !!user.twoFactorEnabledAt,
  };
}

export async function loadUserById(userId: string): Promise<AuthUser | null> {
  const user = await db.user.findFirst({
    where: { id: userId, deletedAt: null, status: "ACTIVE" },
    include: userInclude,
  });
  return user ? toAuthUser(user) : null;
}

export type LoadedSession = {
  session: {
    id: string;
    expires: Date;
    lastActiveAt: Date;
    mfaVerifiedAt: Date | null;
    method: string | null;
  };
  user: AuthUser;
};

/** Session + user + effective permissions in one query. Inactive or deleted users have no session. */
export async function loadSession(token: string): Promise<LoadedSession | null> {
  const row = await db.session.findUnique({
    where: { sessionToken: token },
    include: { user: { include: userInclude } },
  });
  if (!row || row.user.deletedAt || row.user.status !== "ACTIVE") return null;
  return {
    session: {
      id: row.id,
      expires: row.expires,
      lastActiveAt: row.lastActiveAt,
      mfaVerifiedAt: row.mfaVerifiedAt,
      method: row.method,
    },
    user: toAuthUser(row.user),
  };
}

export async function createSession(
  user: Pick<AuthUser, "id" | "permissions">,
  meta: { method: "password" | "magic-link"; ipAddress?: string | null; userAgent?: string | null },
) {
  const isAdmin = user.permissions.has("admin.access");
  const sessionToken = randomBytes(32).toString("base64url");
  const expires = new Date(
    Date.now() + (isAdmin ? ADMIN_SESSION_MAX_AGE_S : DEFAULT_SESSION_MAX_AGE_S) * 1000,
  );
  await db.session.create({
    data: {
      sessionToken,
      userId: user.id,
      expires,
      method: meta.method,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent?.slice(0, 500),
    },
  });
  return { sessionToken, expires };
}

export const touchSession = (id: string) =>
  db.session.update({ where: { id }, data: { lastActiveAt: new Date() } }).catch(() => null);

export const markMfaVerified = (id: string) =>
  db.session.update({
    where: { id },
    data: { mfaVerifiedAt: new Date(), lastActiveAt: new Date() },
  });

export const deleteSessionByToken = (token: string) =>
  db.session.deleteMany({ where: { sessionToken: token } });

export const deleteAllSessionsForUser = (userId: string) =>
  db.session.deleteMany({ where: { userId } });
