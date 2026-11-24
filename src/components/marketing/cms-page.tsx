import type { Metadata } from "next";

import { parseBlocks } from "@/lib/content/blocks";
import { pageMetadata } from "@/lib/seo";
import { getPage } from "@/server/services/content/site";

import { ContentBlocks } from "./content-blocks";
import { PageHero } from "./page-hero";

/** generateMetadata for a CMS-backed route: SEO fields from the CmsPage row, safe fallbacks. */
export async function cmsMetadata(
  slug: string,
  path: string,
  fallback: { title: string; description: string },
): Promise<Metadata> {
  const page = await getPage(slug);
  return pageMetadata({
    title: page?.seoTitle ?? page?.title ?? fallback.title,
    description: page?.seoDescription ?? fallback.description,
    path,
  });
}

/** Header + body blocks for a CMS page. Pass children for page-specific sections below the copy. */
export async function CmsPageView({
  slug,
  path,
  name,
  eyebrow,
  fallbackTitle,
  children,
  parent,
}: {
  slug: string;
  path: string;
  name: string;
  eyebrow?: string;
  fallbackTitle: string;
  children?: React.ReactNode;
  parent?: { name: string; path: string };
}) {
  const page = await getPage(slug);
  const blocks = parseBlocks(page?.blocks, `page ${slug}`);
  const [first, ...rest] = blocks;
  const intro = first?.type === "paragraph" ? first : null;
  return (
    <>
      <PageHero
        crumbs={[...(parent ? [parent] : []), { name, path }]}
        eyebrow={eyebrow}
        title={page?.title ?? fallbackTitle}
        intro={
          intro ? <ContentBlocks blocks={[intro]} className="text-lg sm:text-xl" /> : undefined
        }
      />
      {(intro ? rest : blocks).length > 0 && (
        <div className="container-marketing pb-16">
          <ContentBlocks blocks={intro ? rest : blocks} />
        </div>
      )}
      {children}
    </>
  );
}
