/**
 * JSON-LD validation (pure, tested; used by e2e/seo.spec.ts). Checks that every block is valid
 * JSON, uses schema.org, names only real types, and has the properties Google's rich results need
 * for the types we publish. Returns human-readable problems ([] = valid).
 */
type Node = Record<string, unknown>;

/** schema.org types we use (and their nested types). Anything else is a typo or an invented type. */
export const KNOWN_TYPES = new Set([
  "LocalBusiness",
  "HomeAndConstructionBusiness",
  "Organization",
  "WebSite",
  "WebPage",
  "Service",
  "Offer",
  "PriceSpecification",
  "UnitPriceSpecification",
  "AggregateRating",
  "Rating",
  "Review",
  "Person",
  "PostalAddress",
  "City",
  "Place",
  "GeoCoordinates",
  "OpeningHoursSpecification",
  "FAQPage",
  "Question",
  "Answer",
  "BreadcrumbList",
  "ListItem",
  "BlogPosting",
  "Article",
  "ImageObject",
  "ItemList",
  "JobPosting",
  "ContactPoint",
]);

const REQUIRED: Record<string, string[]> = {
  LocalBusiness: ["name", "address", "telephone", "url"],
  Service: ["name", "serviceType", "provider"],
  FAQPage: ["mainEntity"],
  Question: ["name", "acceptedAnswer"],
  Answer: ["text"],
  BreadcrumbList: ["itemListElement"],
  ListItem: ["position", "name"],
  BlogPosting: ["headline", "datePublished", "author"],
  AggregateRating: ["ratingValue", "reviewCount"],
  PostalAddress: ["addressLocality", "addressRegion", "addressCountry"],
  Offer: ["priceCurrency"],
};

const typesOf = (n: Node): string[] => {
  const t = n["@type"];
  return Array.isArray(t) ? t.map(String) : t ? [String(t)] : [];
};

function walk(n: unknown, path: string, out: string[]) {
  if (Array.isArray(n)) return n.forEach((x, i) => walk(x, `${path}[${i}]`, out));
  if (!n || typeof n !== "object") return;
  const node = n as Node;
  for (const t of typesOf(node)) {
    if (!KNOWN_TYPES.has(t)) out.push(`${path}: unknown schema.org type "${t}"`);
    for (const prop of REQUIRED[t] ?? []) {
      const v = node[prop];
      if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length))
        out.push(`${path} (${t}): missing "${prop}"`);
    }
  }
  if (typesOf(node).includes("AggregateRating")) {
    const value = Number(node.ratingValue);
    const count = Number(node.reviewCount);
    if (!(value >= 1 && value <= 5))
      out.push(`${path}: ratingValue ${String(node.ratingValue)} is outside 1–5`);
    if (!(Number.isInteger(count) && count > 0))
      out.push(`${path}: reviewCount must be a positive integer`);
  }
  if (typesOf(node).includes("ListItem") && !Number.isInteger(Number(node.position)))
    out.push(`${path}: ListItem position must be an integer`);
  for (const [k, v] of Object.entries(node))
    if (k !== "@type" && k !== "@context") walk(v, `${path}.${k}`, out);
}

/** Validate the raw text of one <script type="application/ld+json">. */
export function validateJsonLd(raw: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return [`invalid JSON: ${(e as Error).message}`];
  }
  const roots = Array.isArray(data) ? data : [data];
  const out: string[] = [];
  roots.forEach((r, i) => {
    const ctx = (r as Node)?.["@context"];
    if (ctx !== "https://schema.org" && ctx !== "http://schema.org")
      out.push(`[${i}]: @context must be https://schema.org`);
    if (!typesOf(r as Node).length && !(r as Node)?.["@graph"]) out.push(`[${i}]: missing @type`);
    walk(r, `[${i}]`, out);
  });
  return out;
}
