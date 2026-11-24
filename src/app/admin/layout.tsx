import { AppProviders } from "@/components/shell/app-providers";
import type { Metadata } from "next";

import { AdminLayout } from "@/components/admin/admin-layout";
import { formatShortDate } from "@/lib/dates";
import { requirePermission } from "@/server/auth/current-user";
import { can } from "@/server/auth/can";
import { toShellUser } from "@/server/auth/shell-user";
import { shellCounts } from "@/server/services/admin-shell";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | Brightnest admin" },
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requirePermission("admin.access", { resource: "/admin" });
  const counts = await shellCounts(user);
  return (
    <AppProviders>
      <AdminLayout
        user={toShellUser(user)}
        today={formatShortDate()}
        badges={counts.badges}
        unreadNotifications={counts.unread}
        canBook={can(user, "jobs.edit")}
      >
        {children}
      </AdminLayout>
    </AppProviders>
  );
}
