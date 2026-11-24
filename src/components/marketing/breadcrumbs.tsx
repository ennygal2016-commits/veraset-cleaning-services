import Link from "next/link";

import { breadcrumbJsonLd } from "@/lib/seo";

import { JsonLd } from "./json-ld";

export type Crumb = { name: string; path: string };

/** "Home / Services / Deep cleaning" with BreadcrumbList structured data. Last item = current page. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  const all = [{ name: "Home", path: "/" }, ...items];
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-ink-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          {all.map((c, i) => (
            <li key={c.path} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden>/</span>}
              {i < all.length - 1 ? (
                <Link
                  href={c.path}
                  className="text-green underline underline-offset-2 hover:text-green-dark"
                >
                  {c.name}
                </Link>
              ) : (
                <span aria-current="page">{c.name}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <JsonLd data={breadcrumbJsonLd(all)} />
    </>
  );
}
