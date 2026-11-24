import Image from "next/image";
import Link from "next/link";

import { parseInline, type Block } from "@/lib/content/blocks";
import { cn } from "@/lib/utils";

/** Renders inline **bold** and [links](/path) as React nodes — no HTML from content is ever injected. */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((n, i) => {
        if (n.kind === "bold")
          return (
            <strong key={i} className="font-semibold text-ink">
              {n.text}
            </strong>
          );
        if (n.kind === "link") {
          // green-dark keeps 4.5:1 on every callout tint (green on blue-tint is 4.37:1).
          const cls = "font-semibold text-green-dark underline underline-offset-4 hover:text-ink";
          return n.href.startsWith("/") ? (
            <Link key={i} href={n.href} className={cls}>
              {n.text}
            </Link>
          ) : (
            <a
              key={i}
              href={n.href}
              className={cls}
              {...(n.href.startsWith("https:") ? { rel: "noopener noreferrer" } : {})}
            >
              {n.text}
            </a>
          );
        }
        return <span key={i}>{n.text}</span>;
      })}
    </>
  );
}

const calloutTone = { info: "bg-blue-tint", sun: "bg-sun-tint", green: "bg-green-tint" } as const;

/** Long-form content (CMS pages, blog posts) with comfortable reading measure. */
export function ContentBlocks({ blocks, className }: { blocks: Block[]; className?: string }) {
  return (
    <div
      className={cn(
        "flex max-w-[68ch] flex-col gap-5 text-[17px] leading-[1.7] text-ink-2",
        className,
      )}
    >
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading":
            return b.level === 2 ? (
              <h2
                key={i}
                className="mt-4 font-display text-[28px] leading-tight font-bold text-ink"
              >
                {b.text}
              </h2>
            ) : (
              <h3 key={i} className="mt-2 font-display text-xl font-bold text-ink">
                {b.text}
              </h3>
            );
          case "paragraph":
            return (
              <p key={i}>
                <Inline text={b.text} />
              </p>
            );
          case "list": {
            const Tag = b.ordered ? "ol" : "ul";
            return (
              <Tag
                key={i}
                className={cn(
                  "flex flex-col gap-2 pl-6",
                  b.ordered ? "list-decimal" : "list-disc marker:text-green",
                )}
              >
                {b.items.map((it, j) => (
                  <li key={j} className="pl-1">
                    <Inline text={it} />
                  </li>
                ))}
              </Tag>
            );
          }
          case "callout":
            return (
              <aside
                key={i}
                className={cn("rounded-2xl px-5 py-4 text-[16px] text-ink", calloutTone[b.tone])}
              >
                {b.title && <p className="mb-1 font-semibold">{b.title}</p>}
                <p>
                  <Inline text={b.text} />
                </p>
              </aside>
            );
          case "quote":
            return (
              <figure key={i} className="border-l-4 border-sun pl-5">
                <blockquote className="font-display text-2xl leading-snug font-semibold text-ink">
                  <Inline text={b.text} />
                </blockquote>
                {b.cite && (
                  <figcaption className="mt-2 text-sm text-ink-muted">{b.cite}</figcaption>
                )}
              </figure>
            );
          case "image":
            return (
              <figure key={i} className="my-2">
                {/* Media-library image (/media/{id}) through the image optimiser: resized per
                    viewport, AVIF/WebP, lazy; stored dimensions reserve the space (no CLS). */}
                <Image
                  src={b.src}
                  alt={b.alt}
                  width={b.width ?? 1200}
                  height={b.height ?? 800}
                  sizes="(max-width: 768px) 100vw, 720px"
                  className="h-auto w-full rounded-2xl bg-ground"
                />
                {b.caption && (
                  <figcaption className="mt-2 text-sm text-ink-muted">{b.caption}</figcaption>
                )}
              </figure>
            );
        }
      })}
    </div>
  );
}
