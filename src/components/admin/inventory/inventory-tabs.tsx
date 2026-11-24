"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin/inventory", label: "Stock" },
  { href: "/admin/inventory/requests", label: "Requests" },
  { href: "/admin/inventory/purchase-orders", label: "Purchase orders" },
  { href: "/admin/inventory/equipment", label: "Equipment" },
  { href: "/admin/inventory/keys", label: "Keys" },
  { href: "/admin/inventory/cost", label: "Cost per job" },
  { href: "/admin/inventory/catalogue", label: "Suppliers & locations" },
];
const SECTIONS = TABS.slice(1).map((t) => t.href);

export function InventoryTabs() {
  const path = usePathname();
  return (
    <nav
      aria-label="Inventory sections"
      className="flex gap-1 overflow-x-auto border-b border-line"
    >
      {TABS.map((t) => {
        // Stock is home for /admin/inventory and item pages (/admin/inventory/{id}).
        const active =
          t.href === "/admin/inventory"
            ? path === t.href ||
              (path.startsWith("/admin/inventory/") && !SECTIONS.some((h) => path.startsWith(h)))
            : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center border-b-2 px-4 text-[15px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green",
              active ? "border-green text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
