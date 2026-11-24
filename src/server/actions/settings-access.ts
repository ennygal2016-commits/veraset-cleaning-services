"use server";

/** Users, roles and permissions (roles.manage). Every change is audited by the service. */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requirePermission } from "@/server/auth/current-user";
import {
  deleteRole,
  inviteUser,
  resendInvite,
  saveRole,
  setMfaRequired,
  setUserActive,
  setUserRoles,
} from "@/server/services/settings/access";

type R = { ok: true; id?: string } | { ok: false; error: string };
const id = z.uuid();
const bad = { ok: false as const, error: "Invalid request." };
const manage = () => requirePermission("roles.manage");
const refresh = () => revalidatePath("/admin/settings/users", "layout");

export async function inviteUserAction(input: unknown): Promise<R> {
  const user = await manage();
  const r = await inviteUser(user, input);
  if (r.ok) refresh();
  return r;
}
export async function resendInviteAction(userId: string): Promise<R> {
  const user = await manage();
  if (!id.safeParse(userId).success) return bad;
  return resendInvite(user, userId);
}
export async function setUserRolesAction(userId: string, roleKeys: string[]): Promise<R> {
  const user = await manage();
  const p = z.array(z.string().max(40)).max(10).safeParse(roleKeys);
  if (!id.safeParse(userId).success || !p.success) return bad;
  const r = await setUserRoles(user, userId, p.data);
  if (r.ok) refresh();
  return r;
}
export async function setMfaRequiredAction(userId: string, required: boolean): Promise<R> {
  const user = await manage();
  if (!id.safeParse(userId).success || typeof required !== "boolean") return bad;
  const r = await setMfaRequired(user, userId, required);
  if (r.ok) refresh();
  return r;
}
export async function setUserActiveAction(userId: string, active: boolean): Promise<R> {
  const user = await manage();
  if (!id.safeParse(userId).success || typeof active !== "boolean") return bad;
  const r = await setUserActive(user, userId, active);
  if (r.ok) refresh();
  return r;
}
export async function saveRoleAction(roleId: string | null, input: unknown): Promise<R> {
  const user = await manage();
  if (roleId !== null && !id.safeParse(roleId).success) return bad;
  const r = await saveRole(user, roleId, input);
  if (r.ok) refresh();
  return r;
}
export async function deleteRoleAction(roleId: string): Promise<R> {
  const user = await manage();
  if (!id.safeParse(roleId).success) return bad;
  const r = await deleteRole(user, roleId);
  if (r.ok) refresh();
  return r;
}
