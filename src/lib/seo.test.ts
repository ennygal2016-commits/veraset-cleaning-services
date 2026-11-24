import { describe, expect, it } from "vitest";

import {
  breadcrumbJsonLd,
  faqJsonLd,
  localBusinessJsonLd,
  pageMetadata,
  serializeJsonLd,
  serviceJsonLd,
} from "./seo";

describe("JSON-LD", () => {
  it("escapes < so CMS text can't break out of the script tag", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script>");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });

  it("omits aggregateRating unless a real rating is supplied", () => {
    expect(localBusinessJsonLd({ areaServed: ["Toronto"] })).not.toHaveProperty("aggregateRating");
    expect(
      localBusinessJsonLd({ areaServed: ["Toronto"], rating: { value: 4.84, count: 12 } })
        .aggregateRating,
    ).toMatchObject({
      ratingValue: "4.8",
      reviewCount: 12,
    });
  });

  it("adds a price offer only when a published price exists", () => {
    const base = {
      name: "Deep clean",
      description: "d",
      path: "/cleaning-services/deep-cleaning",
      areaServed: ["Toronto"],
    };
    expect(serviceJsonLd(base)).not.toHaveProperty("offers");
    expect(serviceJsonLd({ ...base, lowPriceCents: 18900 }).offers).toMatchObject({
      price: "189.00",
      priceCurrency: "CAD",
    });
  });

  it("builds FAQPage and BreadcrumbList", () => {
    expect(faqJsonLd([])).toBeNull();
    expect(faqJsonLd([{ question: "Q?", answer: "A." }])).toMatchObject({
      "@type": "FAQPage",
      mainEntity: [{ name: "Q?" }],
    });
    const crumbs = breadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Services", path: "/cleaning-services" },
    ]);
    expect(crumbs.itemListElement).toHaveLength(2);
  });
});

describe("pageMetadata", () => {
  it("sets an absolute canonical URL and Open Graph data", () => {
    const meta = pageMetadata({ title: "Pricing", description: "d", path: "/pricing" });
    expect(String(meta.alternates?.canonical)).toMatch(/^https?:\/\/[^/]+\/pricing$/);
    expect(meta.openGraph).toMatchObject({ title: "Pricing", locale: "en_CA" });
  });
});
