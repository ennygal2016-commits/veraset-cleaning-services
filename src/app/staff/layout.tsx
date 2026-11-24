import type { Metadata, Viewport } from "next";

import { AppProviders } from "@/components/shell/app-providers";
import { StaffAppProvider } from "@/components/staff/app/provider";
import { SyncIndicator } from "@/components/staff/app/sync-indicator";
import { StaffLayout } from "@/components/staff/staff-layout";
import { BRAND } from "@/lib/brand";
import { requirePermission } from "@/server/auth/current-user";
import { unreadFromOffice } from "@/server/services/staff-app/messages";

export const metadata: Metadata = {
  title: { default: "Today", template: "%s | Brightnest staff" },
  robots: { index: false },
  manifest: "/staff.webmanifest",
  appleWebApp: { capable: true, title: "Brightnest", statusBarStyle: "default" },
  icons: { apple: "/icons/staff/180" },
};
export const viewport: Viewport = { themeColor: BRAND.green, viewportFit: "cover" };
export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requirePermission("staffapp.access", { resource: "/staff" });
  const unread = await unreadFromOffice(user.id);
  return (
    <AppProviders>
      <StaffAppProvider userId={user.id}>
        <StaffLayout unread={unread} status={<SyncIndicator />}>
          {children}
        </StaffLayout>
      </StaffAppProvider>
    </AppProviders>
  );
}
