import type { Metadata } from "next";
import Link from "next/link";

import { Logo } from "@/components/ui/logo";

import { ControlsDemo } from "./_sections/controls";
import { DomainDemo } from "./_sections/domain";
import { FoundationsDemo } from "./_sections/foundations";
import { OverlaysDemo } from "./_sections/overlays";
import { SurfacesDemo } from "./_sections/surfaces";
import { TableDemo } from "./_sections/table";

export const metadata: Metadata = { title: "UI kit" };

const sections = [
  { id: "foundations", label: "Foundations" },
  { id: "buttons", label: "Buttons & controls" },
  { id: "surfaces", label: "Cards & surfaces" },
  { id: "overlays", label: "Overlays & navigation" },
  { id: "domain", label: "Domain components" },
  { id: "table", label: "Data table" },
];

export default function UiKitPage() {
  return (
    <div className="min-h-dvh bg-ground">
      <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur-md">
        <div className="container-marketing flex min-h-16 flex-wrap items-center gap-x-6 gap-y-2 py-2">
          <Logo href="/dev" size="sm" />
          <nav aria-label="UI kit sections" className="min-w-0 flex-1 overflow-x-auto">
            <ul className="flex gap-1">
              {sections.map((s) => (
                <li key={s.id} className="shrink-0">
                  <a
                    href={`#${s.id}`}
                    className="inline-flex min-h-11 items-center rounded-pill px-3 text-sm font-medium text-ink-2 hover:bg-neutral-tint hover:text-ink"
                  >
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <Link
            href="/dev"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-green underline underline-offset-4"
          >
            All dev tools
          </Link>
        </div>
      </header>
      <main id="main" className="container-marketing flex flex-col gap-20 py-12">
        <div className="flex flex-col gap-2">
          <p className="eyebrow text-green">Design system</p>
          <h1 className="font-display text-5xl font-bold">Brightnest UI kit</h1>
          <p className="max-w-2xl text-lg text-ink-2">
            Tokens, primitives, domain components and layout shells. Development only.
          </p>
        </div>
        <FoundationsDemo />
        <ControlsDemo />
        <SurfacesDemo />
        <OverlaysDemo />
        <DomainDemo />
        <TableDemo />
      </main>
    </div>
  );
}
