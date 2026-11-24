import Link from "next/link";

import { Logo } from "@/components/ui/logo";

const links = [
  { href: "/dev/ui", label: "UI kit", note: "Every component and variant" },
  { href: "/dev/layouts/marketing", label: "Marketing layout", note: "SiteHeader + SiteFooter" },
  { href: "/dev/layouts/portal", label: "Portal layout", note: "Client portal top tabs" },
  { href: "/dev/layouts/admin", label: "Admin layout", note: "Ink sidebar + top bar" },
  { href: "/dev/layouts/staff", label: "Staff layout", note: "Cleaner PWA bottom tabs" },
];

export default function DevIndex() {
  return (
    <main className="container-marketing flex flex-col gap-8 py-16">
      <Logo />
      <h1 className="font-display text-4xl font-bold">Developer tools</h1>
      <ul className="grid gap-3 sm:grid-cols-2">
        {links.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              className="flex min-h-11 flex-col gap-1 rounded-card border border-line bg-surface p-5 hover:border-green"
            >
              <span className="font-semibold text-ink">{l.label}</span>
              <span className="text-sm text-ink-2">{l.note}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
