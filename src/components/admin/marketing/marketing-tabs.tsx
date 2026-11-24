"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const GROUPS = [
  {
    label: "Website",
    tabs: [
      { href: "/admin/marketing/pages", label: "Pages" },
      { href: "/admin/marketing/services", label: "Services" },
      { href: "/admin/marketing/cities", label: "Cities" },
      { href: "/admin/marketing/blog", label: "Blog" },
      { href: "/admin/marketing/faqs", label: "FAQs" },
      { href: "/admin/marketing/team", label: "Team" },
      { href: "/admin/marketing/media", label: "Media" },
      { href: "/admin/marketing/redirects", label: "Redirects" },
    ],
  },
  {
    label: "Growth",
    tabs: [
      { href: "/admin/marketing/reviews", label: "Reviews" },
      { href: "/admin/marketing/promos", label: "Promo codes" },
      { href: "/admin/marketing/referrals", label: "Referrals" },
      { href: "/admin/marketing/gift-cards", label: "Gift cards" },
      { href: "/admin/marketing/campaigns", label: "Campaigns" },
    ],
  },
];

export function MarketingTabs() {
  const path = usePathname();
  const link = (href: string, label: string) => {
    const active = href === "/admin/marketing" ? path === href : path.startsWith(href);
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "inline-flex min-h-11 items-center border-b-2 px-3 text-[15px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green",
          active ? "border-green text-ink" : "border-transparent text-ink-2 hover:text-ink",
        )}
      >
        {label}
      </Link>
    );
  };
  return (
    <nav
      aria-label="Marketing sections"
      className="flex gap-1 overflow-x-auto border-b border-line"
    >
      {link("/admin/marketing", "Overview")}
      {GROUPS.map((g) => (
        <div
          key={g.label}
          role="group"
          aria-label={g.label}
          className="flex items-stretch gap-1 border-l border-line pl-2"
        >
          {g.tabs.map((t) => link(t.href, t.label))}
        </div>
      ))}
    </nav>
  );
}
