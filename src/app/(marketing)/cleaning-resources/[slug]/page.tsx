import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/marketing/breadcrumbs";
import { ContentBlocks } from "@/components/marketing/content-blocks";
import { CtaBand } from "@/components/marketing/cta-band";
import { JsonLd } from "@/components/marketing/json-ld";
import { PostCard } from "@/components/marketing/post-card";
import { Section } from "@/components/marketing/section";
import { formatToronto } from "@/lib/dates";
import { articleJsonLd, pageMetadata } from "@/lib/seo";
import { getPost, getRelatedPosts, listPostSlugs } from "@/server/services/content/blog";

export const revalidate = 3600;

export async function generateStaticParams() {
  return (await listPostSlugs()).map((p) => ({ slug: p.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await getPost((await params).slug);
  if (!post) return {};
  return pageMetadata({
    title: post.seoTitle ?? post.title,
    description: post.seoDescription ?? post.excerpt ?? post.title,
    path: `/cleaning-resources/${post.slug}`,
    type: "article",
  });
}

export default async function PostPage({ params }: Props) {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) notFound();
  const related = await getRelatedPosts(slug);
  const path = `/cleaning-resources/${slug}`;
  return (
    <>
      <JsonLd
        data={articleJsonLd({
          title: post.title,
          description: post.excerpt ?? post.title,
          path,
          author: post.author ?? "Brightnest team",
          published: post.publishedAt,
          modified: post.updatedAt,
        })}
      />
      <article className="container-marketing pt-8 pb-16 sm:pt-10">
        <Breadcrumbs
          items={[
            { name: "Cleaning resources", path: "/cleaning-resources" },
            { name: post.title, path },
          ]}
        />
        <header className="mb-10 flex max-w-3xl flex-col gap-4">
          {post.category && <p className="eyebrow text-green">{post.category}</p>}
          <h1 className="font-display text-[38px] leading-[1.06] font-bold text-ink sm:text-[54px]">
            {post.title}
          </h1>
          <p className="text-[15px] text-ink-2">
            By <span className="font-semibold text-ink">{post.author ?? "Brightnest team"}</span> ·{" "}
            <time dateTime={post.publishedAt}>
              {formatToronto(post.publishedAt, "MMMM d, yyyy")}
            </time>{" "}
            · {post.minutes} min read
          </p>
        </header>
        {post.cover && (
          // Media-library image (/media/{id}).
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={post.cover.src}
            alt={post.cover.alt}
            className="mb-10 aspect-[16/9] w-full max-w-4xl rounded-card object-cover"
          />
        )}
        <ContentBlocks blocks={post.body} />
      </article>
      {related.length > 0 && (
        <Section tone="surface" labelledBy="related-title">
          <h2 id="related-title" className="mb-8 font-display text-[32px] font-bold text-ink">
            Related articles
          </h2>
          <ul className="grid gap-5 md:grid-cols-3">
            {related.map((p) => (
              <li key={p.slug} className="relative">
                <PostCard post={p} headingLevel="h3" />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="pt-[104px] max-md:pt-16">
        <CtaBand
          title="Rather we did it for you?"
          text="See your price in under a minute."
          primary={{ label: "Get my price", href: "/book" }}
        />
      </div>
    </>
  );
}
