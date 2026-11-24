import type { Metadata } from "next";

import { AppProviders } from "@/components/shell/app-providers";
import { LocationSwitcher } from "@/components/portal/location-switcher";
import { PortalLayout } from "@/components/portal/portal-layout";
import { portalNav } from "@/lib/site";
import { requirePermission } from "@/server/auth/current-user";
import { toShellUser } from "@/server/auth/shell-user";
import { db } from "@/server/db";
import { requirePortal } from "@/server/services/portal/scope";

export const metadata: Metadata = {
  title: { default: "My account", template: "%s | Brightnest" },
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requirePermission("portal.access", { resource: "/account" });
  const scope = await requirePortal();
  const nav = portalNav.filter((i) =>
    i.href === "/account/invoices"
      ? scope.canBilling
      : i.href === "/account/quotes"
        ? scope.canQuotes
        : true,
  );
  const locations =
    scope.propertyIds.length > 1
      ? await db.property.findMany({
          where: { id: { in: scope.propertyIds } },
          orderBy: { createdAt: "asc" },
          select: { id: true, label: true, line1: true },
        })
      : [];
  return (
    <AppProviders>
      <PortalLayout
        user={toShellUser(user)}
        nav={nav}
        toolbar={
          locations.length > 1 ? (
            <LocationSwitcher
              active={scope.activePropertyId}
              locations={locations.map((l) => ({
                id: l.id,
                label: l.label ? `${l.label} · ${l.line1}` : l.line1,
              }))}
            />
          ) : undefined
        }
      >
        {children}
      </PortalLayout>
    </AppProviders>
  );
}
