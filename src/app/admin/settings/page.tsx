import Link from "next/link";
import {
  BellRing,
  Building2,
  ClipboardCheck,
  Headset,
  Landmark,
  Map,
  Plug,
  ReceiptText,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Users,
  Webhook,
  type LucideIcon,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import type { Permission } from "@/server/auth/permissions";
import { canAny } from "@/server/auth/can";
import { requireAnyPermission } from "@/server/auth/current-user";

export const metadata = { title: "Settings" };

const SECTIONS: {
  href: string;
  title: string;
  text: string;
  icon: LucideIcon;
  any: Permission[];
}[] = [
  {
    href: "/admin/settings/company",
    title: "Company",
    text: "Name, logo, HST number, address, phone, business hours, holidays, time zone",
    icon: Building2,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/services",
    title: "Services & add-ons",
    text: "What can be booked online, team sizes, default checklists, add-on prices",
    icon: Sparkles,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/pricing",
    title: "Pricing rules",
    text: "Size-band prices, frequency discounts, surcharges and minimums — versioned with effective dates, plus a price simulator",
    icon: ReceiptText,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/zones",
    title: "Service zones",
    text: "Postal-code prefixes and areas drawn on the map; switch zones on or off; waitlist per zone",
    icon: Map,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/policies",
    title: "Policies",
    text: "Cancellation window and fee, deposit, re-clean window, lockout fee, booking rules; checklists and SLAs",
    icon: ClipboardCheck,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/users",
    title: "Users & roles",
    text: "Invite people, assign roles, custom roles from the permission list, force two-factor, deactivate",
    icon: Users,
    any: ["roles.manage"],
  },
  {
    href: "/admin/settings/integrations",
    title: "Integrations",
    text: "Stripe, Twilio, email, Google, QuickBooks, Mailchimp — status, test buttons, webhook URLs",
    icon: Plug,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/notifications",
    title: "Notifications",
    text: "Message templates, channels on/off, delivery log",
    icon: BellRing,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/support",
    title: "Support",
    text: "SLA policies per ticket type and priority, canned replies",
    icon: Headset,
    any: ["support.view"],
  },
  {
    href: "/admin/settings/accounting",
    title: "Accounting",
    text: "QuickBooks Online connection, item and tax mapping, sync status",
    icon: Landmark,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/webhooks",
    title: "Webhooks",
    text: "Signed events for Zapier and other integrations, with a retry log",
    icon: Webhook,
    any: ["settings.view"],
  },
  {
    href: "/admin/settings/audit",
    title: "Audit log",
    text: "Every create, update and delete with who, when and before/after values",
    icon: ScrollText,
    any: ["audit.view"],
  },
];

/** Settings hub (PRD §7.14). Each section checks its own permission; owners see everything. */
export default async function SettingsPage() {
  const user = await requireAnyPermission(
    ["settings.view", "roles.manage", "audit.view", "support.view"],
    { resource: "/admin/settings" },
  );
  const visible = SECTIONS.filter((s) => canAny(user, s.any));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Settings"
        description="Changes take effect immediately and every change is recorded in the audit log."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Settings" }]}
      />
      <ul className="grid gap-3 md:grid-cols-2">
        {visible.map((s) => (
          <li key={s.href}>
            <Link
              href={s.href}
              className="flex h-full items-start gap-4 rounded-card-admin border border-line bg-surface p-5 hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
            >
              <s.icon aria-hidden className="mt-0.5 size-6 shrink-0 text-green" />
              <span className="flex flex-col gap-1">
                <span className="font-display text-lg font-bold text-ink">{s.title}</span>
                <span className="text-ink-2">{s.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-2 text-sm text-ink-2">
        <ShieldCheck aria-hidden className="size-4 text-green" />
        API keys and secrets are set in the server environment, never stored here.
      </p>
    </div>
  );
}
