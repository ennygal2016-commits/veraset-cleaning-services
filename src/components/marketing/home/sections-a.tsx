import Link from "next/link";
import { ArrowUpRight, Building2, Check, Home } from "lucide-react";

import type { HomeContent } from "@/lib/content/home";
import { cn } from "@/lib/utils";
import type { CityCard } from "@/server/services/content/community";
import type { ServiceCard } from "@/server/services/content/catalog";
import { Button } from "@/components/ui/button";

import { Section, SectionHeading } from "../section";

export function CityStrip({ cities }: { cities: CityCard[] }) {
  return (
    <div className="border-y border-line bg-surface">
      <nav
        aria-label="Cities we serve"
        className="container-marketing flex min-h-16 flex-wrap items-center gap-x-7 gap-y-1 py-3"
      >
        <span className="text-sm font-medium text-ink-muted">Now serving</span>
        {cities.map((c) => (
          <Link
            key={c.slug}
            href={`/service-areas/${c.slug}`}
            className="inline-flex min-h-11 items-center text-base font-semibold text-ink hover:text-green"
          >
            {c.name}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function Split({ content }: { content: HomeContent["split"] }) {
  const cards = [
    { key: "homes", c: content.homes, icon: Home, href: "/book", tone: "sun" as const },
    {
      key: "biz",
      c: content.businesses,
      icon: Building2,
      href: "/contact?type=business",
      tone: "ink" as const,
    },
  ];
  return (
    <Section labelledBy="split-title">
      <SectionHeading id="split-title" eyebrow={content.eyebrow} title={content.title} />
      <div className="grid gap-6 lg:grid-cols-2">
        {cards.map(({ key, c, icon: Icon, href, tone }) => (
          <article
            key={key}
            className={cn(
              "flex flex-col gap-5 rounded-card p-8 sm:p-10",
              tone === "sun" ? "border border-sun/50 bg-sun-tint" : "bg-ink text-on-ink",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "grid size-14 place-items-center rounded-2xl",
                tone === "sun" ? "bg-sun text-ink" : "bg-green text-white",
              )}
            >
              <Icon className="size-6" />
            </span>
            <h3 className="font-display text-[32px] font-bold">{c.title}</h3>
            <p
              className={cn(
                "text-[17px] leading-relaxed",
                tone === "sun" ? "text-ink-2" : "text-on-ink-muted",
              )}
            >
              {c.text}
            </p>
            <ul className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
              {c.bullets.map((b) => (
                <li key={b} className="flex items-center gap-2 text-[15px]">
                  <Check
                    aria-hidden
                    className={cn("size-4 shrink-0", tone === "sun" ? "text-green" : "text-sun")}
                  />{" "}
                  {b}
                </li>
              ))}
            </ul>
            <div className="pt-2">
              <Button asChild size="md" variant={tone === "sun" ? "primary" : "sun"}>
                <Link href={href} prefetch={href.startsWith("/book") ? false : undefined}>
                  {c.cta}
                </Link>
              </Button>
            </div>
          </article>
        ))}
      </div>
    </Section>
  );
}

const badge = [
  "bg-green-tint text-green-dark",
  "bg-sun-tint text-sun-ink",
  "bg-blue-tint text-blue",
];

export function ServicesGrid({
  content,
  services,
  pricePlaceholder,
  limit = 6,
  hideAction = false,
  startIndex = 0,
  headingId = "services-title",
}: {
  content: HomeContent["services"];
  services: ServiceCard[];
  pricePlaceholder: string;
  limit?: number;
  hideAction?: boolean;
  startIndex?: number;
  /** Unique per page when the grid appears more than once (ids and landmark names must be unique). */
  headingId?: string;
}) {
  return (
    <Section labelledBy={headingId}>
      <SectionHeading
        id={headingId}
        eyebrow={content.eyebrow}
        title={content.title}
        action={
          hideAction ? undefined : (
            <Button asChild variant="secondary" size="md">
              <Link href="/cleaning-services">All services</Link>
            </Button>
          )
        }
      />
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {services.slice(0, limit).map((s, i) => (
          <li key={s.slug}>
            <Link
              href={`/cleaning-services/${s.slug}`}
              className="group flex h-full flex-col gap-4 rounded-card border border-line bg-surface p-7 transition-shadow hover:shadow-raised"
            >
              <span className="flex items-center justify-between">
                <span
                  className={cn(
                    "grid size-12 place-items-center rounded-xl font-display text-lg font-bold",
                    badge[(i + startIndex) % 3],
                  )}
                >
                  {String(i + startIndex + 1).padStart(2, "0")}
                </span>
                <ArrowUpRight
                  aria-hidden
                  className="size-5 text-green transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                />
              </span>
              <span className="font-display text-2xl font-bold text-ink">{s.name}</span>
              <span className="flex-1 text-[15px] leading-relaxed text-ink-2">{s.description}</span>
              <span className="text-sm font-semibold text-green-dark">
                {s.customQuote
                  ? "Custom quote"
                  : `From ${s.startingPriceCents ? `$${Math.round(s.startingPriceCents / 100)}` : pricePlaceholder}`}
                {s.hours && !s.customQuote ? ` · ${s.hours.min}–${s.hours.max} hrs` : ""}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function HowItWorks({ content }: { content: HomeContent["howItWorks"] }) {
  return (
    <Section tone="surface" labelledBy="how-title">
      <SectionHeading
        id="how-title"
        eyebrow={content.eyebrow}
        title={content.title}
        align="center"
      />
      <ol className="grid gap-5 md:grid-cols-3">
        {content.steps.map((s, i) => (
          <li key={s.title} className="flex flex-col gap-3 rounded-card bg-ground p-8">
            <span
              aria-hidden
              className="font-display text-[56px] leading-none font-bold text-green"
            >
              {String(i + 1).padStart(2, "0")}
            </span>
            <h3 className="font-display text-2xl font-bold text-ink">{s.title}</h3>
            <p className="text-[16px] leading-relaxed text-ink-2">{s.text}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
