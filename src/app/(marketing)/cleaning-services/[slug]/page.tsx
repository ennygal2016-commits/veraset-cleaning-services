import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CtaBand } from "@/components/marketing/cta-band";
import { FaqList } from "@/components/marketing/faq-list";
import { JsonLd } from "@/components/marketing/json-ld";
import { ReviewCard } from "@/components/marketing/review-card";
import { Section, SectionHeading } from "@/components/marketing/section";
import {
  AddOnList,
  ComparisonTable,
  RoomChecklist,
  ServiceHero,
} from "@/components/marketing/service/service-parts";
import { faqJsonLd, pageMetadata, serviceJsonLd } from "@/lib/seo";
import { getComparison, getServiceDetail, listServices } from "@/server/services/content/catalog";
import { listCities, listReviews } from "@/server/services/content/community";
import { getSiteSettings } from "@/server/services/content/site";

export const revalidate = 3600;

export async function generateStaticParams() {
  return (await listServices()).map((s) => ({ slug: s.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const service = await getServiceDetail((await params).slug);
  if (!service) return {};
  return pageMetadata({
    title: service.seoTitle ?? service.name,
    description: service.seoDescription ?? service.heroIntro ?? service.description ?? service.name,
    path: `/cleaning-services/${service.slug}`,
  });
}

export default async function ServicePage({ params }: Props) {
  const { slug } = await params;
  const service = await getServiceDetail(slug);
  if (!service) notFound();
  const [settings, comparison, cities, reviews] = await Promise.all([
    getSiteSettings(),
    getComparison(),
    listCities(),
    listReviews({ serviceSlug: slug, limit: 3 }),
  ]);
  const ph = settings.placeholders.price;
  const residential = service.category === "RESIDENTIAL";

  return (
    <>
      <JsonLd
        data={[
          serviceJsonLd({
            name: service.name,
            description: service.heroIntro ?? service.description ?? service.name,
            path: `/cleaning-services/${slug}`,
            areaServed: cities.map((c) => c.name),
            lowPriceCents: service.startingPriceCents,
          }),
          faqJsonLd(service.faqs),
        ]}
      />
      <ServiceHero service={service} pricePlaceholder={ph} />

      {service.rooms.length > 0 && (
        <Section tone="surface" labelledBy="included-title">
          <SectionHeading
            id="included-title"
            eyebrow="What's included"
            title="Room by room checklist"
          />
          <RoomChecklist rooms={service.rooms} />
        </Section>
      )}

      {residential && (
        <Section innerClassName="grid gap-12 lg:grid-cols-[1fr_1.27fr]">
          {service.addOns.length > 0 && (
            <div aria-labelledby="addons-title" role="region">
              <SectionHeading id="addons-title" eyebrow="Add-ons" title="Make it yours" />
              <AddOnList addOns={service.addOns} pricePlaceholder={ph} />
            </div>
          )}
          {comparison.rows.length > 0 && (
            <div aria-labelledby="compare-title" role="region">
              <SectionHeading id="compare-title" eyebrow="Compare" title="Deep vs regular clean" />
              <ComparisonTable comparison={comparison} />
            </div>
          )}
        </Section>
      )}

      {service.faqs.length > 0 && (
        <Section
          tone="surface"
          labelledBy="service-faq-title"
          innerClassName="grid gap-10 lg:grid-cols-[1fr_1.8fr]"
        >
          <SectionHeading
            id="service-faq-title"
            eyebrow="FAQs"
            title={`${service.name} questions`}
          />
          <FaqList faqs={service.faqs} />
        </Section>
      )}

      {reviews.length > 0 && (
        <Section labelledBy="service-reviews-title">
          <SectionHeading
            id="service-reviews-title"
            eyebrow="Reviews"
            title="From verified bookings."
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
          tone="green"
          title={service.ctaTitle ?? `Book your ${service.name.toLowerCase()}.`}
          text={service.ctaText}
          primary={
            service.customQuote || !service.bookableOnline
              ? { label: "Request a quote", href: `/contact?service=${slug}` }
              : { label: "Start booking", href: `/book?service=${slug}` }
          }
          showCall={false}
        />
      </div>
    </>
  );
}
