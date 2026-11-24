/**
 * CMS content blocks (CmsPage.blocks, BlogPost.body). Stored as JSON, validated with zod on read.
 * Text supports a tiny, safe inline syntax — **bold** and [label](/path) — never raw HTML.
 */
import { z } from "zod";

const text = z.string().min(1).max(5000);
export const MEDIA_SRC = /^\/media\/[0-9a-f-]{36}$/;

export const blockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heading"),
    level: z.union([z.literal(2), z.literal(3)]).default(2),
    text,
  }),
  z.object({ type: z.literal("paragraph"), text }),
  z.object({
    type: z.literal("list"),
    ordered: z.boolean().default(false),
    items: z.array(text).min(1),
  }),
  z.object({
    type: z.literal("callout"),
    tone: z.enum(["info", "sun", "green"]).default("info"),
    title: z.string().max(200).optional(),
    text,
  }),
  z.object({ type: z.literal("quote"), text, cite: z.string().max(200).optional() }),
  z.object({
    type: z.literal("image"),
    /** Only media-library images (/media/{id}) — never hot-linked URLs. */
    src: z.string().regex(MEDIA_SRC, "Images must come from the media library"),
    alt: z.string().max(300).default(""),
    caption: z.string().max(300).optional(),
    width: z.number().int().positive().max(10_000).optional(),
    height: z.number().int().positive().max(10_000).optional(),
  }),
]);

export type Block = z.infer<typeof blockSchema>;
/** Authoring shape (defaults optional) — for seeds and the CMS editor. */
export type BlockInput = z.input<typeof blockSchema>;

/** Parse stored JSON into blocks, dropping (and reporting) anything invalid instead of crashing a page. */
export function parseBlocks(value: unknown, context = "content"): Block[] {
  if (!Array.isArray(value)) return [];
  const out: Block[] = [];
  for (const raw of value) {
    const parsed = blockSchema.safeParse(raw);
    if (parsed.success) out.push(parsed.data);
    else
      console.warn(
        `[content] skipped invalid block in ${context}:`,
        parsed.error.issues[0]?.message,
      );
  }
  return out;
}

export type InlineNode =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "link"; text: string; href: string };

const INLINE_RE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Only same-site paths, https, mailto and tel links survive; anything else becomes plain text. */
export function safeHref(href: string): string | null {
  if (/^\/(?!\/)/.test(href)) return href;
  if (/^(https:\/\/|mailto:|tel:\+?\d)/i.test(href)) return href;
  return null;
}

export function parseInline(input: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let last = 0;
  for (const m of input.matchAll(INLINE_RE)) {
    if (m.index > last) nodes.push({ kind: "text", text: input.slice(last, m.index) });
    if (m[1]) nodes.push({ kind: "bold", text: m[1] });
    else {
      const href = safeHref(m[3]!);
      nodes.push(href ? { kind: "link", text: m[2]!, href } : { kind: "text", text: m[2]! });
    }
    last = m.index + m[0].length;
  }
  if (last < input.length) nodes.push({ kind: "text", text: input.slice(last) });
  return nodes;
}

/** Plain text of blocks (for reading time, excerpts, search). */
export function blocksToText(blocks: Block[]): string {
  return blocks
    .map((b) =>
      b.type === "list" ? b.items.join(" ") : b.type === "image" ? (b.caption ?? "") : b.text,
    )
    .join(" ")
    .replace(/\*\*|\[|\]\([^)]*\)/g, "");
}

/** Minutes to read at ~220 words per minute, at least 1. */
export function readingMinutes(blocks: Block[]): number {
  const words = blocksToText(blocks).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}
