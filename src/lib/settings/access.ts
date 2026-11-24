/**
 * Users & roles rules (pure, tested): what the office may change without locking the business
 * out of its own back office.
 */
export type RoleRef = { key: string; isSystem: boolean };

export const ROLE_KEY_RE = /^[A-Z][A-Z0-9_]{2,39}$/;

/** "Bookkeeper (part-time)" → "BOOKKEEPER_PART_TIME" for a new custom role. */
export const roleKeyFrom = (name: string) =>
  name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "CUSTOM_ROLE";

/**
 * Owner keeps everything (nobody can edit their way out of settings); the portal roles' grants are
 * fixed because portal row-scoping is built around them.
 */
export const LOCKED_ROLES = ["OWNER", "CLIENT", "CLIENT_CONTACT"];
export const roleEditable = (r: RoleRef) => !LOCKED_ROLES.includes(r.key);
/** System roles stay (seeded, referenced in code); custom roles can be deleted once nobody holds them. */
export const roleDeletable = (r: RoleRef, holders: number) => !r.isSystem && holders === 0;

export type AccessCheck = { ok: true } | { ok: false; error: string };

/**
 * Role assignment / deactivation guard.
 * - You can't deactivate yourself or take away your own Owner role.
 * - There must always be at least one active Owner.
 */
export function checkAccessChange(input: {
  actorId: string;
  targetId: string;
  targetIsOwner: boolean;
  activeOwners: number;
  change: { kind: "roles"; nextRoles: string[] } | { kind: "deactivate" };
}): AccessCheck {
  const losesOwner =
    input.targetIsOwner &&
    (input.change.kind === "deactivate" || !input.change.nextRoles.includes("OWNER"));
  if (input.change.kind === "deactivate" && input.actorId === input.targetId)
    return { ok: false, error: "You can't deactivate your own account." };
  if (losesOwner && input.actorId === input.targetId)
    return { ok: false, error: "You can't remove your own Owner role. Ask another owner." };
  if (losesOwner && input.activeOwners <= 1)
    return { ok: false, error: "There must be at least one active owner." };
  if (input.change.kind === "roles" && input.change.nextRoles.length === 0)
    return { ok: false, error: "Pick at least one role." };
  return { ok: true };
}

/** Group permission keys by module for the role editor ("clients.edit" → "clients"). */
export function groupPermissions<P extends { key: string }>(
  perms: readonly P[],
): { module: string; items: P[] }[] {
  const map = new Map<string, P[]>();
  for (const p of perms) {
    const m = p.key.split(".")[0]!;
    map.set(m, [...(map.get(m) ?? []), p]);
  }
  return [...map.entries()].map(([module, items]) => ({ module, items }));
}
