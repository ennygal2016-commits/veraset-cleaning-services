import type { ShellUser } from "@/components/shell/user-menu";

import type { AuthUser } from "./can";
import { SYSTEM_ROLES } from "./permissions";

/** Shape the layout shells need (no secrets; permissions only filter navigation). */
export function toShellUser(user: AuthUser): ShellUser {
  const roleNames = user.roles.map((r) => SYSTEM_ROLES[r as keyof typeof SYSTEM_ROLES]?.name ?? r);
  return {
    name: user.name ?? user.email,
    email: user.email,
    role: roleNames.join(", "),
    permissions: [...user.permissions],
  };
}
