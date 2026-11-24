import Link from "next/link";
import { ChevronRight } from "lucide-react";

import type { HomeContent } from "@/lib/content/home";
import { cn } from "@/lib/utils";
import type { CityCard, ReviewCard as Review } from "@/server/services/content/community";
import { Button } from "@/components/ui/button";

import { ReviewCard } from "../review-card";
import { Section, SectionHeading } from "../section";

export function WhyUs({ content }: { content: HomeContent["whyUs"] }) {
  return (
    <Section
      tone="ink"
      labelledBy="why-title"
      innerClassName="grid gap-12 lg:grid-cols-[1fr_1.55fr]"
    >
      <div className="flex flex-col gap-5">
        <p className="eyebrow text-sun">{content.eyebrow}</p>
        <h2
          id="why-title"
          className="font-display text-[34px] leading-[1.06] font-bold sm:text-[48px]"
        >
          {content.title}
        </h2>
        <p className="text-lg leading-relaxed text-on-ink-muted">{content.text}</p>
        <div>
          <Button asChild variant="sun" size="md">
            <Link href="/book" prefetch={false}>
              {content.cta}
            </Link>
          </Button>
        </div>
      </div>
      <ul className="grid sm:grid-cols-2">
        {content.tiles.map((t, i) => (
          <li
            key={t.title}
            className={cn(
              "flex flex-col gap-2 border-ink-line p-7",
              i < content.tiles.length - 2 && "border-b",
              i % 2 === 0 && "sm:border-r",
            )}
          >
            <span aria-hidden className="mb-2 size-2.5 rounded-full bg-sun" />
            <h3 className="text-lg font-semibold">{t.title}</h3>
            <p className="text-[15px] leading-relaxed text-on-ink-muted">{t.text}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export type PlanCard = { label: string; headline: string; note: string; popular?: boolean };

export function Plans({ content, plans }: { content: HomeContent["plans"]; plans: PlanCard[] }) {
  return (
    <Section labelledBy="plans-title">
      <SectionHeading
        id="plans-title"
        eyebrow={content.eyebrow}
        title={content.title}
        intro={content.note}
      />
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((p) => (
          <li
            key={p.label}
            className={cn(
              "relative flex flex-col gap-3 rounded-card border bg-surface p-7",
              p.popular ? "border-2 border-green" : "border-line",
            )}
          >
            {p.popular && (
              <span className="absolute -top-3 left-6 rounded-pill bg-green px-2.5 py-1 text-xs font-semibold text-white">
                Most popular
              </span>
            )}
            <h3 className="text-base font-semibold text-ink">{p.label}</h3>
            <p className="font-display text-[36px] leading-none font-bold text-ink">{p.headline}</p>
            <p className="text-sm text-ink-2">{p.note}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Reviews({
  content,
  reviews,
  placeholder,
}: {
  content: HomeContent["reviews"];
  reviews: Review[];
  placeholder: { text: string; author: string };
}) {
  const items: Review[] = reviews.length
    ? reviews.slice(0, 3)
    : [
        {
          id: "placeholder",
          rating: 5,
          body: placeholder.text,
          author: placeholder.author,
          location: null,
          service: null,
          isSample: true,
          source: "INTERNAL" as const,
        },
      ];
  return (
    <Section tone="surface" labelledBy="reviews-title">
      <SectionHeading
        id="reviews-title"
        eyebrow={content.eyebrow}
        title={content.title}
        action={
          <Link
            href="/reviews"
            className="inline-flex min-h-11 items-center text-[15px] text-ink-2 underline underline-offset-4 hover:text-ink"
          >
            {content.note}
          </Link>
        }
      />
      <ul className="grid gap-5 md:grid-cols-3">
        {items.map((r, i) => (
          <li key={r.id}>
            <ReviewCard review={r} index={i} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Rough Greater Sudbury layout: projects city lat/lng into the map box (illustrative, not to scale). */
function project(lat: number, lng: number) {
  const x = ((lng + 81.3) / (81.3 - 80.75)) * 100;
  const y = ((46.7 - lat) / (46.7 - 46.36)) * 100;
  return { x: Math.min(82, Math.max(6, x)), y: Math.min(78, Math.max(8, y)) };
}

export function Areas({ content, cities }: { content: HomeContent["areas"]; cities: CityCard[] }) {
  return (
    <Section labelledBy="areas-title" innerClassName="grid items-center gap-12 lg:grid-cols-2">
      <div>
        <SectionHeading id="areas-title" eyebrow={content.eyebrow} title={content.title} />
        <ul className="grid gap-3 sm:grid-cols-2">
          {cities.map((c) => (
            <li key={c.slug}>
              <Link
                href={`/service-areas/${c.slug}`}
                className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-5 font-semibold text-ink hover:border-green"
              >
                {c.name} <ChevronRight aria-hidden className="size-4 text-green" />
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-[15px] text-ink-2">{content.note}</p>
      </div>
      <div
        aria-hidden
        className="relative aspect-[584/560] overflow-hidden rounded-card bg-green-tint"
      >
        <div className="absolute inset-x-0 bottom-0 h-[14%] bg-blue-tint" />
        <span className="eyebrow absolute bottom-4 left-6 text-[12px] text-blue">Ramsey Lake</span>
        {cities
          .filter((c) => c.lat && c.lng)
          .map((c) => {
            const { x, y } = project(c.lat!, c.lng!);
            return (
              <span
                key={c.slug}
                className="absolute flex -translate-y-1/2 items-center gap-2"
                style={{ left: `${x}%`, top: `${y}%` }}
              >
                <span className="size-5 rounded-full border-[3px] border-surface bg-green shadow-float" />
                <span className="rounded-pill bg-surface px-2.5 py-1 text-[13px] font-semibold text-ink shadow-card">
                  {c.name}
                </span>
              </span>
            );
          })}
      </div>
    </Section>
  );
}
