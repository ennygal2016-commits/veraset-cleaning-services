import { describe, expect, it } from "vitest";

import {
  articleJsonLd,
  breadcrumbJsonLd,
  faqJsonLd,
  localBusinessJsonLd,
  serializeJsonLd,
  serviceJsonLd,
} from "@/lib/seo";

import { validateJsonLd } from "./jsonld";

describe("JSON-LD validation", () => {
  it("every builder we publish produces valid schema.org", () => {
    const blocks = [
      localBusinessJsonLd({
        areaServed: ["Toronto", "Mississauga"],
        rating: { value: 4.8, count: 37 },
      }),
      localBusinessJsonLd({ areaServed: ["Toronto"], rating: null }),
      serviceJsonLd({
        name: "Deep cleaning",
        description: "Top to bottom",
        path: "/cleaning-services/deep-cleaning",
        areaServed: ["Toronto"],
        lowPriceCents: 21900,
      }),
      faqJsonLd([{ question: "Do you bring supplies?", answer: "Yes." }])!,
      breadcrumbJsonLd([
        { name: "Home", path: "/" },
        { name: "Services", path: "/cleaning-services" },
      ]),
      articleJsonLd({
        title: "How to",
        description: "d",
        path: "/cleaning-resources/x",
        author: "Team",
        published: "2026-01-01",
        modified: "2026-02-01",
      }),
    ];
    for (const b of blocks) expect(validateJsonLd(serializeJsonLd(b))).toEqual([]);
  });
  it("catches invented types, missing properties and bad ratings", () => {
    expect(validateJsonLd("{not json")[0]).toMatch(/invalid JSON/);
    expect(
      validateJsonLd(
        JSON.stringify({
          "@context": "https://schema.org",
          "@type": ["LocalBusiness", "HouseCleaningService"],
          name: "x",
          url: "u",
          telephone: "t",
          address: {
            "@type": "PostalAddress",
            addressLocality: "T",
            addressRegion: "ON",
            addressCountry: "CA",
          },
        }),
      ),
    ).toEqual(['[0]: unknown schema.org type "HouseCleaningService"']);
    expect(
      validateJsonLd(
        JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [{ "@type": "Question", name: "Q" }],
        }),
      ),
    ).toEqual(['[0].mainEntity[0] (Question): missing "acceptedAnswer"']);
    expect(
      validateJsonLd(
        JSON.stringify({
          "@context": "https://schema.org",
          "@type": "AggregateRating",
          ratingValue: "7",
          reviewCount: 0,
        }),
      ),
    ).toEqual(["[0]: ratingValue 7 is outside 1–5", "[0]: reviewCount must be a positive integer"]);
    expect(validateJsonLd(JSON.stringify({ "@type": "WebSite" }))).toEqual([
      "[0]: @context must be https://schema.org",
    ]);
  });
});
