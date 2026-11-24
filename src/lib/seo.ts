/** SEO helpers: absolute URLs, page metadata and schema.org JSON-LD builders (pure). */
import type { Metadata } from "next";

import { site } from "./site";

export const baseUrl = () =>
  (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const absoluteUrl = (path = "/") =>
  `${baseUrl()}${path.startsWith("/") ? path : `/${path}`}`;

/** Metadata with canonical URL and Open Graph/Twitter cards for a public page. */
export function pageMetadata(opts: {
  title: string;
  description: string;
  path: string;
  image?: string;
  type?: "website" | "article";
}): Metadata {
  const url = absoluteUrl(opts.path);
  return {
    title: opts.title,
    description: opts.description,
    alternates: { canonical: url },
    openGraph: {
      title: opts.title,
      description: opts.description,
      url,
      siteName: site.name,
      locale: "en_CA",
      type: opts.type ?? "website",
      ...(opts.image ? { images: [{ url: opts.image, width: 1200, height: 630 }] } : {}),
    },
    twitter: { card: "summary_large_image", title: opts.title, description: opts.description },
  };
}

type Json = Record<string, unknown>;
const ORG_ID = () => absoluteUrl("/#business");

/** LocalBusiness/CleaningService. NAP must match the footer and Google Business Profile. */
export function localBusinessJsonLd(opts: {
  areaServed: string[];
  rating?: { value: number; count: number } | null;
}): Json {
  return {
    "@context": "https://schema.org",
    "@type": ["LocalBusiness", "HomeAndConstructionBusiness"],
    "@id": ORG_ID(),
    name: site.legalName,
    url: absoluteUrl("/"),
    telephone: site.phone.href.replace("tel:", ""),
    priceRange: "$$",
    address: {
      "@type": "PostalAddress",
      addressLocality: site.address.city,
      addressRegion: site.address.province,
      postalCode: site.address.postalCode,
      addressCountry: "CA",
    },
    areaServed: opts.areaServed.map((name) => ({ "@type": "City", name })),
    openingHoursSpecification: {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      opens: "08:00",
      closes: "19:00",
    },
    ...(opts.rating ? { aggregateRating: aggregateRating(opts.rating) } : {}),
  };
}

/** Only ever built from real, published ratings — never from placeholders. */
export function aggregateRating(r: { value: number; count: number }): Json {
  return {
    "@type": "AggregateRating",
    ratingValue: r.value.toFixed(1),
    reviewCount: r.count,
    bestRating: 5,
    worstRating: 1,
  };
}

export function serviceJsonLd(opts: {
  name: string;
  description: string;
  path: string;
  areaServed: string[];
  lowPriceCents?: number | null;
}): Json {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: opts.name,
    serviceType: opts.name,
    description: opts.description,
    url: absoluteUrl(opts.path),
    provider: { "@id": ORG_ID() },
    areaServed: opts.areaServed.map((name) => ({ "@type": "City", name })),
    ...(opts.lowPriceCents
      ? {
          offers: {
            "@type": "Offer",
            priceCurrency: "CAD",
            price: (opts.lowPriceCents / 100).toFixed(2),
            priceSpecification: {
              "@type": "PriceSpecification",
              minPrice: (opts.lowPriceCents / 100).toFixed(2),
              priceCurrency: "CAD",
            },
          },
        }
      : {}),
  };
}

export function faqJsonLd(faqs: { question: string; answer: string }[]): Json | null {
  if (!faqs.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: absoluteUrl(it.path),
    })),
  };
}

export function articleJsonLd(opts: {
  title: string;
  description: string;
  path: string;
  author: string;
  published: string;
  modified: string;
}): Json {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: opts.title,
    description: opts.description,
    url: absoluteUrl(opts.path),
    author: { "@type": "Person", name: opts.author },
    publisher: { "@id": ORG_ID() },
    datePublished: opts.published,
    dateModified: opts.modified,
  };
}

/** JSON for a <script type="application/ld+json">, with "<" escaped so content can't close the tag. */
export const serializeJsonLd = (data: Json | Json[]) =>
  JSON.stringify(data).replace(/</g, "\\u003c");
