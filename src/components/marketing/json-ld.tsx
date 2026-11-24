import { serializeJsonLd } from "@/lib/seo";

/** Structured data for search engines. Nulls are skipped so callers can pass optional schemas. */
type Schema = Record<string, unknown> | null;

export function JsonLd({ data }: { data: Schema | Schema[] }) {
  const items = (Array.isArray(data) ? data : [data]).filter(
    (d): d is Record<string, unknown> => d !== null,
  );
  if (!items.length) return null;
  return (
    <script
      type="application/ld+json"
      // Serialised with "<" escaped (serializeJsonLd), so CMS text can't close the tag.
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(items.length === 1 ? items[0]! : items) }}
    />
  );
}
