import { SettingsTabs, type SettingsTab } from "@/components/admin/settings/settings-tabs";
import type { Permission } from "@/server/auth/permissions";
import { can } from "@/server/auth/can";
import { getCurrentUser } from "@/server/auth/current-user";

/** Settings sections, each gated by its own permission (pages enforce it; the nav just hides). */
const TABS: (SettingsTab & { any: Permission[] })[] = [
  {
    href: "/admin/settings",
    label: "Overview",
    any: ["settings.view", "roles.manage", "audit.view", "support.view"],
  },
  { href: "/admin/settings/company", label: "Company", any: ["settings.view"] },
  { href: "/admin/settings/services", label: "Services", any: ["settings.view"] },
  { href: "/admin/settings/pricing", label: "Pricing", any: ["settings.view"] },
  { href: "/admin/settings/zones", label: "Zones", any: ["settings.view"] },
  { href: "/admin/settings/policies", label: "Policies", any: ["settings.view"] },
  { href: "/admin/settings/users", label: "Users & roles", any: ["roles.manage"] },
  { href: "/admin/settings/integrations", label: "Integrations", any: ["settings.view"] },
  { href: "/admin/settings/notifications", label: "Notifications", any: ["settings.view"] },
  { href: "/admin/settings/support", label: "Support", any: ["support.view"] },
  { href: "/admin/settings/accounting", label: "Accounting", any: ["settings.view"] },
  { href: "/admin/settings/webhooks", label: "Webhooks", any: ["settings.view"] },
  { href: "/admin/settings/audit", label: "Audit log", any: ["audit.view"] },
];

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const tabs = user
    ? TABS.filter((t) => t.any.some((p) => can(user, p))).map(({ href, label }) => ({
        href,
        label,
      }))
    : [];
  return (
    <div className="flex flex-col gap-5">
      {tabs.length > 1 && <SettingsTabs tabs={tabs} />}
      {children}
    </div>
  );
}
