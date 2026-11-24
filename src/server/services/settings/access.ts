/**
 * Users, roles and permissions (roles.manage). Permissions are read from the DB on every request
 * (session.ts toAuthUser), so role edits apply on the user's next click. Invites create an
 * INVITED login with a 7-day set-password link; setting the password activates it.
 */
import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { z } from "zod";

import {
  checkAccessChange,
  roleDeletable,
  roleEditable,
  roleKeyFrom,
  ROLE_KEY_RE,
} from "@/lib/settings/access";
import { env } from "@/env";
import { isPermission, PERMISSIONS } from "@/server/auth/permissions";
import { deleteAllSessionsForUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { logAudit } from "@/server/services/audit";

type Actor = { id: string };
type Result = { ok: true; id?: string } | { ok: false; error: string };
const PORTAL_ROLES = ["CLIENT", "CLIENT_CONTACT"];
const INVITE_TTL_MS = 7 * 24 * 3600_000;

/** Office and field logins (client logins are managed from Clients → Contacts). */
export async function listUsers(f: { q?: string; role?: string; status?: string } = {}) {
  const q = f.q?.trim();
  return db.user.findMany({
    where: {
      deletedAt: null,
      roles: { some: { role: { key: f.role ? f.role : { notIn: PORTAL_ROLES } } } },
      ...(f.status && ["INVITED", "ACTIVE", "SUSPENDED", "DEACTIVATED"].includes(f.status)
        ? { status: f.status as "ACTIVE" }
        : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { email: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      email: true,
      status: true,
      lastLoginAt: true,
      twoFactorEnabledAt: true,
      mfaRequired: true,
      createdAt: true,
      roles: { select: { role: { select: { key: true, name: true, requires2fa: true } } } },
    },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    take: 500,
  });
}

export async function listRoles() {
  const roles = await db.role.findMany({
    include: {
      permissions: { include: { permission: { select: { key: true } } } },
      _count: { select: { users: true } },
    },
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
  });
  return roles.map((r) => ({
    id: r.id,
    key: r.key,
    name: r.name,
    description: r.description,
    isSystem: r.isSystem,
    requires2fa: r.requires2fa,
    holders: r._count.users,
    permissions: r.permissions.map((p) => p.permission.key).sort(),
    editable: roleEditable(r),
    deletable: roleDeletable(r, r._count.users),
  }));
}

const activeOwners = () =>
  db.user.count({
    where: { deletedAt: null, status: "ACTIVE", roles: { some: { role: { key: "OWNER" } } } },
  });

async function roleIdsFor(keys: string[]) {
  const roles = await db.role.findMany({
    where: { key: { in: keys } },
    select: { id: true, key: true },
  });
  return roles.length === new Set(keys).size ? roles : null;
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

async function sendInvite(
  user: { id: string; email: string; name: string | null },
  inviter: string,
) {
  const token = randomBytes(32).toString("base64url");
  await db.$transaction([
    db.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
    db.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        ipAddress: "invite",
      },
    }),
  ]);
  const link = new URL(`/reset-password?token=${token}`, env.NEXT_PUBLIC_APP_URL).toString();
  const first = (user.name ?? "").split(" ")[0] || "there";
  const esc = (s: string) => s.replace(/[<>&"]/g, "");
  await sendEmail({
    to: user.email,
    subject: "You're invited to Brightnest",
    tag: "user-invite",
    text: `Hi ${first},\n\n${inviter} invited you to the Brightnest back office. Set your password here (the link works for 7 days):\n${link}\n\nIf you weren't expecting this, you can ignore this email.`,
    html: `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">Hi ${esc(first)},<br><br>${esc(inviter)} invited you to the Brightnest back office.<br><br><a href="${link}" style="display:inline-block;background:#0E7C66;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Set your password</a><br><br>The link works for 7 days. If you weren't expecting this, you can ignore this email.</p>`,
  });
}

const inviteSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z
    .email()
    .max(160)
    .transform((e) => e.trim().toLowerCase()),
  roleKeys: z.array(z.string()).min(1, "Pick at least one role").max(10),
  mfaRequired: z.boolean().default(false),
});

export async function inviteUser(
  actor: Actor & { name?: string | null },
  raw: unknown,
): Promise<Result> {
  const p = inviteSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form" };
  if (p.data.roleKeys.some((k) => PORTAL_ROLES.includes(k)))
    return { ok: false, error: "Client logins are added from the client's Contacts tab." };
  const roles = await roleIdsFor(p.data.roleKeys);
  if (!roles) return { ok: false, error: "Unknown role." };
  if (await db.user.findUnique({ where: { email: p.data.email } }))
    return { ok: false, error: "Someone already has a login with that email." };
  const user = await db.user.create({
    data: {
      name: p.data.name,
      email: p.data.email,
      status: "INVITED",
      mfaRequired: p.data.mfaRequired,
      createdById: actor.id,
      roles: { create: roles.map((r) => ({ roleId: r.id })) },
    },
  });
  await logAudit({
    actor,
    action: "CREATE",
    entity: "User",
    entityId: user.id,
    after: {
      name: p.data.name,
      email: p.data.email,
      status: "INVITED",
      roles: p.data.roleKeys,
      mfaRequired: p.data.mfaRequired,
    },
  });
  await sendInvite(user, actor.name ?? "Your team");
  return { ok: true, id: user.id };
}

export async function resendInvite(
  actor: Actor & { name?: string | null },
  userId: string,
): Promise<Result> {
  const u = await db.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!u || u.status !== "INVITED")
    return {
      ok: false,
      error: "Only invited users who haven't signed in yet can get a new invite.",
    };
  await sendInvite(u, actor.name ?? "Your team");
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    reason: "Invite re-sent",
  });
  return { ok: true };
}

async function loadTarget(userId: string) {
  return db.user.findFirst({
    where: { id: userId, deletedAt: null },
    include: { roles: { include: { role: { select: { key: true } } } } },
  });
}

export async function setUserRoles(
  actor: Actor,
  userId: string,
  roleKeys: string[],
): Promise<Result> {
  const u = await loadTarget(userId);
  if (!u) return { ok: false, error: "User not found." };
  const keys = [...new Set(roleKeys)].sort();
  const current = u.roles.map((r) => r.role.key).sort();
  const check = checkAccessChange({
    actorId: actor.id,
    targetId: userId,
    targetIsOwner: current.includes("OWNER") && u.status === "ACTIVE",
    activeOwners: await activeOwners(),
    change: { kind: "roles", nextRoles: keys },
  });
  if (!check.ok) return check;
  if (keys.some((k) => PORTAL_ROLES.includes(k)) !== current.some((k) => PORTAL_ROLES.includes(k)))
    return { ok: false, error: "Client and office roles can't be mixed on one login." };
  if (JSON.stringify(keys) === JSON.stringify(current)) return { ok: true };
  const roles = await roleIdsFor(keys);
  if (!roles) return { ok: false, error: "Unknown role." };
  await db.$transaction([
    db.userRole.deleteMany({ where: { userId } }),
    db.userRole.createMany({ data: roles.map((r) => ({ userId, roleId: r.id })) }),
  ]);
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    before: { roles: current },
    after: { roles: keys },
  });
  return { ok: true };
}

/** Force (or stop forcing) TOTP for one person; enforced at their next request (middleware → /login/2fa/setup). */
export async function setMfaRequired(
  actor: Actor,
  userId: string,
  required: boolean,
): Promise<Result> {
  const u = await loadTarget(userId);
  if (!u) return { ok: false, error: "User not found." };
  if (u.mfaRequired === required) return { ok: true };
  await db.user.update({ where: { id: userId }, data: { mfaRequired: required } });
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    before: { mfaRequired: u.mfaRequired },
    after: { mfaRequired: required },
  });
  return { ok: true };
}

/** Deactivate = no sign-in, every session ends now. History (jobs, audit) stays. */
export async function setUserActive(
  actor: Actor,
  userId: string,
  active: boolean,
): Promise<Result> {
  const u = await loadTarget(userId);
  if (!u) return { ok: false, error: "User not found." };
  if (!active) {
    const check = checkAccessChange({
      actorId: actor.id,
      targetId: userId,
      targetIsOwner: u.roles.some((r) => r.role.key === "OWNER") && u.status === "ACTIVE",
      activeOwners: await activeOwners(),
      change: { kind: "deactivate" },
    });
    if (!check.ok) return check;
  }
  const status = active ? (u.passwordHash || u.lastLoginAt ? "ACTIVE" : "INVITED") : "DEACTIVATED";
  if (u.status === status) return { ok: true };
  await db.user.update({ where: { id: userId }, data: { status } });
  if (!active) await deleteAllSessionsForUser(userId);
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    before: { status: u.status },
    after: { status },
  });
  return { ok: true };
}

const roleSchema = z.object({
  name: z.string().trim().min(3).max(60),
  description: z.string().trim().max(200).default(""),
  requires2fa: z.boolean(),
  permissions: z.array(z.string()).max(PERMISSIONS.length),
});

/** Create a custom role, or edit a role's name/2FA/permissions (Owner and portal roles are locked). */
export async function saveRole(actor: Actor, id: string | null, raw: unknown): Promise<Result> {
  const p = roleSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form" };
  const perms = [...new Set(p.data.permissions)].filter(isPermission).sort();
  if (perms.length !== new Set(p.data.permissions).size)
    return { ok: false, error: "Unknown permission." };
  if (perms.some((k) => k.startsWith("portal.")))
    return { ok: false, error: "Portal permissions belong to the client roles." };
  const rows = await db.permission.findMany({
    where: { key: { in: perms } },
    select: { id: true, key: true },
  });
  if (!id) {
    const key = roleKeyFrom(p.data.name);
    if (!ROLE_KEY_RE.test(key)) return { ok: false, error: "Use a name with at least 3 letters." };
    if (await db.role.findUnique({ where: { key } }))
      return { ok: false, error: "A role with that name already exists." };
    const role = await db.role.create({
      data: {
        key,
        name: p.data.name,
        description: p.data.description || null,
        requires2fa: p.data.requires2fa,
        isSystem: false,
        createdById: actor.id,
        permissions: { create: rows.map((r) => ({ permissionId: r.id })) },
      },
    });
    await logAudit({
      actor,
      action: "CREATE",
      entity: "Role",
      entityId: role.id,
      after: { key, name: p.data.name, requires2fa: p.data.requires2fa, permissions: perms },
    });
    return { ok: true, id: role.id };
  }
  const role = await db.role.findUnique({
    where: { id },
    include: { permissions: { include: { permission: { select: { key: true } } } } },
  });
  if (!role) return { ok: false, error: "Role not found." };
  if (!roleEditable(role)) return { ok: false, error: `The ${role.name} role is fixed.` };
  const beforePerms = role.permissions.map((x) => x.permission.key).sort();
  const before = {
    name: role.name,
    description: role.description ?? "",
    requires2fa: role.requires2fa,
    permissions: beforePerms,
  };
  const after = {
    name: role.isSystem ? role.name : p.data.name,
    description: p.data.description,
    requires2fa: p.data.requires2fa,
    permissions: perms,
  };
  const changed = Object.keys(after).filter(
    (k) =>
      JSON.stringify(before[k as keyof typeof before]) !==
      JSON.stringify(after[k as keyof typeof after]),
  );
  if (!changed.length) return { ok: true, id };
  await db.$transaction([
    db.role.update({
      where: { id },
      data: {
        name: after.name,
        description: after.description || null,
        requires2fa: after.requires2fa,
      },
    }),
    db.rolePermission.deleteMany({ where: { roleId: id } }),
    db.rolePermission.createMany({ data: rows.map((r) => ({ roleId: id, permissionId: r.id })) }),
  ]);
  const added = perms.filter((k) => !beforePerms.includes(k));
  const removed = beforePerms.filter((k) => !(perms as string[]).includes(k));
  await logAudit({
    actor,
    action: "UPDATE",
    entity: "Role",
    entityId: id,
    before: Object.fromEntries(changed.map((k) => [k, before[k as keyof typeof before]])),
    after: Object.fromEntries(changed.map((k) => [k, after[k as keyof typeof after]])),
    reason: changed.includes("permissions")
      ? `${role.key}: added ${added.join(", ") || "none"}; removed ${removed.join(", ") || "none"}`
      : undefined,
  });
  return { ok: true, id };
}

export async function deleteRole(actor: Actor, id: string): Promise<Result> {
  const role = await db.role.findUnique({
    where: { id },
    include: {
      _count: { select: { users: true } },
      permissions: { include: { permission: { select: { key: true } } } },
    },
  });
  if (!role) return { ok: false, error: "Role not found." };
  if (!roleDeletable(role, role._count.users))
    return {
      ok: false,
      error: role.isSystem
        ? "Built-in roles can't be deleted."
        : "Remove this role from everyone who has it first.",
    };
  await db.role.delete({ where: { id } });
  await logAudit({
    actor,
    action: "DELETE",
    entity: "Role",
    entityId: id,
    before: {
      key: role.key,
      name: role.name,
      permissions: role.permissions.map((p) => p.permission.key),
    },
  });
  return { ok: true };
}
