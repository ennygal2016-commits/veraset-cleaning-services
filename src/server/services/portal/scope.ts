/** Resolve the signed-in client's PortalScope (who they are, which client, which locations). */
import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { forbidden } from "next/navigation";

import { can, type AuthUser } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

import type { PortalScope } from "./scope-where";

export type { PortalScope } from "./scope-where";
export * from "./scope-where";

export const LOCATION_COOKIE = "bn_loc";

/** For pages and actions: requires portal.access and a linked client contact. */
export const requirePortal = cache(async (): Promise<PortalScope> => {
  const user = await requirePermission("portal.access", { resource: "/account" });
  const scope = await scopeFor(user, (await cookies()).get(LOCATION_COOKIE)?.value ?? null);
  if (!scope) forbidden();
  return scope;
});

/** Pure-ish resolver (no request state) — used by tests and by requirePortal. */
export async function scopeFor(
  user: Pick<AuthUser, "id" | "roles" | "permissions">,
  activePropertyId: string | null,
): Promise<PortalScope | null> {
  const contact = await db.contact.findUnique({
    where: { userId: user.id },
    include: {
      client: {
        select: {
          id: true,
          type: true,
          deletedAt: true,
          properties: { where: { deletedAt: null }, select: { id: true } },
        },
      },
      properties: { where: { deletedAt: null }, select: { id: true } },
    },
  });
  if (!contact || contact.deletedAt || contact.client.deletedAt) return null;
  const restricted = user.roles.includes("CLIENT_CONTACT") && !user.roles.includes("CLIENT");
  const propertyIds = (restricted ? contact.properties : contact.client.properties).map(
    (p) => p.id,
  );
  return {
    userId: user.id,
    clientId: contact.clientId,
    contactId: contact.id,
    clientType: contact.client.type,
    propertyIds,
    restricted,
    activePropertyId:
      activePropertyId && propertyIds.includes(activePropertyId) ? activePropertyId : null,
    canBilling: can(user, "portal.billing"),
    canQuotes: can(user, "portal.quotes"),
  };
}
