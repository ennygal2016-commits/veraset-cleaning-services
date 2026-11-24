import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";
import { CtaBand } from "@/components/marketing/cta-band";
import { getPage, listCustomPageSlugs } from "@/server/services/content/site";

/**
 * Pages created in the admin CMS (Marketing → Pages) that have no route file of their own,
 * e.g. /commercial-cleaning-faq or /about/our-story. Static + ISR like every marketing page.
 */
export const revalidate = 3600;

export async function generateStaticParams() {
  return (await listCustomPageSlugs()).map((slug) => ({ slug: slug.split("/") }));
}

type Props = { params: Promise<{ slug: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = (await params).slug.join("/");
  const page = await getPage(slug);
  if (!page || slug.startsWith("fragments/")) return {};
  return cmsMetadata(slug, `/${slug}`, {
    title: page.title,
    description: page.seoDescription ?? page.title,
  });
}

export default async function CustomCmsPage({ params }: Props) {
  const slug = (await params).slug.join("/");
  if (slug.startsWith("fragments/") || slug === "home") notFound();
  const page = await getPage(slug);
  if (!page) notFound();
  return (
    <CmsPageView slug={slug} path={`/${slug}`} name={page.title} fallbackTitle={page.title}>
      <CtaBand
        title="Ready for a cleaner week?"
        text="Instant price for homes. A same-day quote for businesses."
      />
    </CmsPageView>
  );
}
