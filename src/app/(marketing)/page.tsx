import type { Metadata } from "next";

import { CtaBand } from "@/components/marketing/cta-band";
import { FaqList } from "@/components/marketing/faq-list";
import { Hero } from "@/components/marketing/home/hero";
import { CityStrip, HowItWorks, ServicesGrid, Split } from "@/components/marketing/home/sections-a";
import {
  Areas,
  Plans,
  Reviews,
  WhyUs,
  type PlanCard,
} from "@/components/marketing/home/sections-b";
import { JsonLd } from "@/components/marketing/json-ld";
import { Section, SectionHeading } from "@/components/marketing/section";
import { faqJsonLd, localBusinessJsonLd, pageMetadata } from "@/lib/seo";
import { formatPercent } from "@/server/services/content/pricing-display";
import { getPlanDiscounts, listServices } from "@/server/services/content/catalog";
import {
  getRatingSummary,
  listCities,
  listFaqs,
  listReviews,
} from "@/server/services/content/community";
import { getHomeContent, getSiteSettings } from "@/server/services/content/site";
import Link from "next/link";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const { page } = await getHomeContent();
  return {
    ...pageMetadata({
      title: page?.seoTitle ?? "House & Office Cleaning in Sudbury & Area | Veraset",
      description:
        page?.seoDescription ??
        "Regular, deep and office cleaning across Sudbury and surrounding communities.",
      path: "/",
    }),
    title: { absolute: page?.seoTitle ?? "Veraset Cleaning Services — Sudbury & Area" },
  };
}

export default async function HomePage() {
  const [{ content }, services, cities, reviews, rating, faqs, discounts, settings] =
    await Promise.all([
      getHomeContent(),
      listServices(),
      listCities(),
      listReviews({ limit: 3 }),
      getRatingSummary(),
      listFaqs({ featured: true }),
      getPlanDiscounts(),
      getSiteSettings(),
    ]);
  const ph = settings.placeholders;
  const ratingLabel = rating
    ? `${rating.value.toFixed(1)} average from ${rating.count} reviews`
    : `${ph.rating} from ${ph.reviewCount} reviews`;
  const oneTime = services.find((s) => s.slug === "deep-cleaning")?.startingPriceCents;
  const save = (f: string) => (discounts[f] ? `Save ${formatPercent(discounts[f]!)}` : "—");
  const plans: PlanCard[] = [
    {
      label: "One-time",
      headline: oneTime ? `From $${Math.round(oneTime / 100)}` : `From ${ph.price}`,
      note: "Deep clean, move-in/out",
    },
    {
      label: "Bi-weekly",
      headline: save("BIWEEKLY"),
      note: "Every other week, same team",
      popular: true,
    },
    { label: "Weekly", headline: save("WEEKLY"), note: "Best for busy households" },
    { label: "Monthly", headline: save("MONTHLY"), note: "A reset once a month" },
  ];

  return (
    <>
      <JsonLd
        data={[
          localBusinessJsonLd({ areaServed: cities.map((c) => c.name), rating }),
          faqJsonLd(faqs.slice(0, 5)),
        ]}
      />
      <Hero content={content.hero} ratingLabel={ratingLabel} />
      <CityStrip cities={cities} />
      <Split content={content.split} />
      <ServicesGrid content={content.services} services={services} pricePlaceholder={ph.price} />
      <HowItWorks content={content.howItWorks} />
      <WhyUs content={content.whyUs} />
      <Plans content={content.plans} plans={plans} />
      <Reviews
        content={content.reviews}
        reviews={reviews}
        placeholder={{ text: ph.reviewText, author: ph.reviewAuthor }}
      />
      <Areas content={content.areas} cities={cities} />
      <Section
        tone="surface"
        labelledBy="faq-title"
        innerClassName="grid gap-10 lg:grid-cols-[1fr_1.8fr]"
      >
        <div>
          <SectionHeading id="faq-title" eyebrow={content.faq.eyebrow} title={content.faq.title} />
          <Link
            href="/faq"
            className="-mt-6 inline-flex min-h-11 items-center font-semibold text-green underline underline-offset-4"
          >
            See all FAQs <span aria-hidden>&nbsp;→</span>
          </Link>
        </div>
        <FaqList faqs={faqs.slice(0, 5)} />
      </Section>
      <div className="pt-[104px] max-md:pt-16">
        <CtaBand title={content.cta.title} text={content.cta.text} />
      </div>
    </>
  );
}
