import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin } from "lucide-react";

import { ContentBlocks } from "@/components/marketing/content-blocks";
import { CtaBand } from "@/components/marketing/cta-band";
import { JsonLd } from "@/components/marketing/json-ld";
import { PageHero } from "@/components/marketing/page-hero";
import { ReviewCard } from "@/components/marketing/review-card";
import { Section, SectionHeading } from "@/components/marketing/section";
import { parseBlocks } from "@/lib/content/blocks";
import { localBusinessJsonLd, pageMetadata } from "@/lib/seo";
import { listServices } from "@/server/services/content/catalog";
import {
  getCity,
  getRatingSummary,
  listCities,
  listReviews,
} from "@/server/services/content/community";

export const revalidate = 3600;

export async function generateStaticParams() {
  return (await listCities()).map((c) => ({ city: c.slug }));
}

type Props = { params: Promise<{ city: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const city = await getCity((await params).city);
  if (!city) return {};
  return pageMetadata({
    title: city.seoTitle ?? `Cleaning Services in ${city.name}`,
    description: city.seoDescription ?? city.intro ?? `House and office cleaning in ${city.name}.`,
    path: `/service-areas/${city.slug}`,
  });
}

function mapSrc(name: string) {
  const q = encodeURIComponent(`${name}, Ontario, Canada`);
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  return key
    ? `https://www.google.com/maps/embed/v1/place?key=${key}&q=${q}&zoom=11`
    : `https://maps.google.com/maps?q=${q}&z=11&output=embed`;
}

export default async function CityPage({ params }: Props) {
  const city = await getCity((await params).city);
  if (!city) notFound();
  const body = parseBlocks(city.body, `city ${city.slug}`);
  const [services, reviews, rating] = await Promise.all([
    listServices(),
    listReviews({ citySlug: city.slug, limit: 3 }),
    getRatingSummary(),
  ]);

  return (
    <>
      <JsonLd data={localBusinessJsonLd({ areaServed: [city.name], rating })} />
      <PageHero
        crumbs={[
          { name: "Service areas", path: "/service-areas" },
          { name: city.name, path: `/service-areas/${city.slug}` },
        ]}
        eyebrow={`Serving ${city.name}`}
        title={city.headline}
        intro={city.intro}
      />
      <Section tone="surface" innerClassName="grid gap-12 lg:grid-cols-2" labelledBy="hoods-title">
        <div>
          <SectionHeading
            id="hoods-title"
            eyebrow="Neighbourhoods"
            title={`Where we clean in ${city.name}`}
          />
          <ul className="grid grid-cols-2 gap-3">
            {city.neighbourhoods.map((n) => (
              <li
                key={n}
                className="flex items-center gap-2 rounded-2xl bg-ground px-4 py-3 text-[15px] font-medium text-ink"
              >
                <MapPin aria-hidden className="size-4 text-green" /> {n}
              </li>
            ))}
          </ul>
          <h3 className="mt-10 mb-4 font-display text-2xl font-bold text-ink">
            Services in {city.name}
          </h3>
          <ul className="flex flex-wrap gap-2">
            {services.map((s) => (
              <li key={s.slug}>
                <Link
                  href={`/cleaning-services/${s.slug}`}
                  className="inline-flex min-h-11 items-center rounded-pill border border-line-strong px-4 text-[15px] font-medium text-ink hover:border-green"
                >
                  {s.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <iframe
          title={`Map of ${city.name}`}
          src={mapSrc(city.name)}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="aspect-[4/3] w-full rounded-card border border-line"
        />
      </Section>
      {body.length > 0 && (
        <Section labelledBy="city-about-title">
          <h2 id="city-about-title" className="sr-only">
            About cleaning in {city.name}
          </h2>
          <ContentBlocks blocks={body} />
        </Section>
      )}
      {reviews.length > 0 && (
        <Section labelledBy="city-reviews-title">
          <SectionHeading
            id="city-reviews-title"
            eyebrow="Local reviews"
            title={`What ${city.name} clients say`}
          />
          <ul className="grid gap-5 md:grid-cols-3">
            {reviews.map((r, i) => (
              <li key={r.id}>
                <ReviewCard review={r} index={i} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="pt-[104px] max-md:pt-16">
        <CtaBand
          title={`Book a clean in ${city.name}.`}
          text="See your price in under a minute, or call and we'll help."
        />
      </div>
    </>
  );
}
