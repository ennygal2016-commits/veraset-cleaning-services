import {
  BarChart3,
  Boxes,
  BriefcaseBusiness,
  CalendarDays,
  ClipboardCheck,
  Clock,
  FileText,
  Headset,
  LayoutDashboard,
  Megaphone,
  Settings,
  Sparkles,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { Permission } from "@/server/auth/permissions";

export type AdminBadgeKey = "newLeads" | "openTickets";

export type AdminNavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Item is shown only to users holding this permission (any of them, for a list). */
  permission: Permission | Permission[];
  /** Live count shown as a pill (computed by the admin layout). */
  badge?: AdminBadgeKey;
};

export type AdminNavGroup = { label: string; items: AdminNavItem[] };

/** Every admin module from PRD §7, grouped for the sidebar. */
export const adminNav: AdminNavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", href: "/admin", icon: LayoutDashboard, permission: "dashboard.view" },
      {
        label: "Schedule & dispatch",
        href: "/admin/schedule",
        icon: CalendarDays,
        permission: "schedule.view",
      },
    ],
  },
  {
    label: "Sales",
    items: [
      {
        label: "Leads & quotes",
        href: "/admin/leads",
        icon: Sparkles,
        permission: "leads.view",
        badge: "newLeads",
      },
      { label: "Clients", href: "/admin/clients", icon: Users, permission: "clients.view" },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "Jobs", href: "/admin/jobs", icon: BriefcaseBusiness, permission: "jobs.view" },
      { label: "Staff & HR", href: "/admin/staff", icon: UserRound, permission: "staff.view" },
      {
        label: "Timesheets & payroll",
        href: "/admin/timesheets",
        icon: Clock,
        permission: "timesheets.view",
      },
      {
        label: "Quality control",
        href: "/admin/quality",
        icon: ClipboardCheck,
        permission: "quality.view",
      },
      {
        label: "Inventory & keys",
        href: "/admin/inventory",
        icon: Boxes,
        permission: "inventory.view",
      },
    ],
  },
  {
    label: "Money & support",
    items: [
      {
        label: "Invoices & payments",
        href: "/admin/invoices",
        icon: FileText,
        permission: "invoices.view",
      },
      {
        label: "Support inbox",
        href: "/admin/support",
        icon: Headset,
        permission: "support.view",
        badge: "openTickets",
      },
      {
        label: "Marketing & website",
        href: "/admin/marketing",
        icon: Megaphone,
        permission: "cms.view",
      },
      {
        label: "Reports",
        href: "/admin/reports",
        icon: BarChart3,
        permission: ["reports.view", "reports.financial"],
      },
      {
        label: "Settings",
        href: "/admin/settings",
        icon: Settings,
        permission: ["settings.view", "roles.manage", "audit.view"],
      },
    ],
  },
];

/** Nav filtered to what the user may open. No list (dev previews) = show everything. */
export function navFor(permissions?: readonly string[]): AdminNavGroup[] {
  if (!permissions) return adminNav;
  const held = new Set(permissions);
  return adminNav
    .map((g) => ({
      ...g,
      items: g.items.filter((i) =>
        (Array.isArray(i.permission) ? i.permission : [i.permission]).some((p) => held.has(p)),
      ),
    }))
    .filter((g) => g.items.length > 0);
}
