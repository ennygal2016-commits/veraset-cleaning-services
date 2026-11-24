"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const TABS = [
  ["", "Overview"],
  ["/properties", "Properties"],
  ["/jobs", "Jobs"],
  ["/invoices", "Invoices"],
  ["/tickets", "Tickets"],
  ["/notes", "Notes & files"],
] as const;

/** Route-based tabs (each tab is its own URL, so links and refreshes keep the tab). */
export function ClientTabs({
  clientId,
  counts,
}: {
  clientId: string;
  counts: Partial<Record<string, number>>;
}) {
  const path = usePathname();
  const base = `/admin/clients/${clientId}`;
  return (
    <nav aria-label="Client sections" className="-mx-1 overflow-x-auto border-b border-line">
      <ul className="flex min-w-max gap-1 px-1">
        {TABS.map(([seg, label]) => {
          const href = `${base}${seg}`;
          const current = path === href;
          return (
            <li key={seg}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-12 items-center gap-1.5 border-b-2 px-3 text-[15px] font-semibold",
                  current
                    ? "border-green text-ink"
                    : "border-transparent text-ink-2 hover:text-ink",
                )}
              >
                {label}
                {counts[seg] ? (
                  <span className="rounded-pill bg-neutral-tint px-1.5 text-xs text-ink-2">
                    {counts[seg]}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
