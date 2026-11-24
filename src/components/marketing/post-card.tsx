import Link from "next/link";

import { formatToronto } from "@/lib/dates";
import type { PostCard as Post } from "@/server/services/content/blog";

export function PostCard({
  post,
  headingLevel = "h2",
}: {
  post: Post;
  headingLevel?: "h2" | "h3";
}) {
  const H = headingLevel;
  return (
    <article className="flex h-full flex-col gap-3 rounded-card border border-line bg-surface p-7">
      {post.category && <p className="eyebrow text-[12px] text-green">{post.category}</p>}
      <H className="font-display text-[22px] leading-tight font-bold text-ink">
        <Link
          href={`/cleaning-resources/${post.slug}`}
          className="after:absolute after:inset-0 hover:text-green"
        >
          {post.title}
        </Link>
      </H>
      {post.excerpt && (
        <p className="flex-1 text-[15px] leading-relaxed text-ink-2">{post.excerpt}</p>
      )}
      <p className="text-sm text-ink-muted">
        <time dateTime={post.publishedAt}>{formatToronto(post.publishedAt, "MMM d, yyyy")}</time> ·{" "}
        {post.minutes} min read
      </p>
    </article>
  );
}
