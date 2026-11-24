import { Star } from "lucide-react";

import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";
import { CtaBand } from "@/components/marketing/cta-band";
import { JsonLd } from "@/components/marketing/json-ld";
import { ReviewCard } from "@/components/marketing/review-card";
import { Section } from "@/components/marketing/section";
import { localBusinessJsonLd } from "@/lib/seo";
import { getRatingSummary, listCities, listReviews } from "@/server/services/content/community";
import { getSiteSettings } from "@/server/services/content/site";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("reviews", "/reviews", {
    title: "Customer Reviews",
    description: "Reviews from verified bookings and Google.",
  });

export default async function ReviewsPage() {
  const [reviews, rating, settings, cities] = await Promise.all([
    listReviews({ limit: 24 }),
    getRatingSummary(),
    getSiteSettings(),
    listCities(),
  ]);
  const ph = settings.placeholders;
  return (
    <CmsPageView
      slug="reviews"
      path="/reviews"
      name="Reviews"
      eyebrow="Reviews"
      fallbackTitle="Reviews"
    >
      {/* AggregateRating only from real reviews; placeholders are never marked up. */}
      {rating && (
        <JsonLd data={localBusinessJsonLd({ areaServed: cities.map((c) => c.name), rating })} />
      )}
      <Section tone="surface" className="!pt-14">
        <div className="mb-10 flex flex-wrap items-center gap-4 rounded-card bg-ink p-7 text-on-ink">
          <Star aria-hidden className="size-8 fill-sun text-sun" />
          <p className="font-display text-3xl font-bold">
            {rating ? rating.value.toFixed(1) : ph.rating}
          </p>
          <p className="text-on-ink-muted">
            average from {rating ? rating.count : ph.reviewCount} verified reviews
          </p>
        </div>
        {reviews.length ? (
          <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {reviews.map((r, i) => (
              <li key={r.id}>
                <ReviewCard review={r} index={i} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-lg text-ink-2">{ph.reviewText}</p>
        )}
      </Section>
      <CtaBand
        title="Book your first clean."
        text="Then tell us how we did — every rating is read by the office."
      />
    </CmsPageView>
  );
}
