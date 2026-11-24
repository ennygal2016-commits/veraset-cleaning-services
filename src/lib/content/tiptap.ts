/**
 * TipTap (ProseMirror JSON) ⇄ content blocks. The editor is only an authoring surface: what is
 * stored is always Block[] (validated by blockSchema), so the public site never renders HTML from
 * the editor. Supported marks: bold and link (→ **x** and [x](href)). Zod-free: used by the client editor.
 */
import type { Block, BlockInput } from "./blocks";

export type PMMark = { type: string; attrs?: Record<string, unknown> };
export type PMNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: PMMark[];
};
export type PMDoc = { type: "doc"; content: PMNode[] };

const MEDIA = /^\/media\/[0-9a-f-]{36}$/;

/** Inline nodes → the stored inline syntax. */
function inlineText(nodes: PMNode[] | undefined): string {
  let out = "";
  for (const n of nodes ?? []) {
    if (n.type === "hardBreak") {
      out += " ";
      continue;
    }
    if (n.type !== "text" || !n.text) continue;
    // Brackets/asterisks typed by the author would be read as syntax: soften them.
    let t = n.text.replace(/\*\*/g, "*").replace(/\]\(/g, "] (");
    const link = n.marks?.find((m) => m.type === "link");
    const bold = n.marks?.some((m) => m.type === "bold");
    if (bold && !link) t = `**${t}**`;
    if (link && typeof link.attrs?.href === "string") t = `[${t}](${link.attrs.href})`;
    out += t;
  }
  return out.replace(/\s+/g, " ").trim();
}

const paragraphsText = (n: PMNode) =>
  (n.content ?? [])
    .map((c) => (c.type === "paragraph" || c.type === "heading" ? inlineText(c.content) : ""))
    .filter(Boolean)
    .join(" ");

export function docToBlocks(doc: PMDoc | null | undefined): BlockInput[] {
  const blocks: BlockInput[] = [];
  for (const n of doc?.content ?? []) {
    switch (n.type) {
      case "paragraph": {
        const text = inlineText(n.content);
        if (text) blocks.push({ type: "paragraph", text });
        break;
      }
      case "heading": {
        const text = inlineText(n.content).replace(/\*\*|\[|\]\([^)]*\)/g, "");
        const level = Number(n.attrs?.level ?? 2) <= 2 ? 2 : 3;
        if (text) blocks.push({ type: "heading", level, text });
        break;
      }
      case "bulletList":
      case "orderedList": {
        const items = (n.content ?? []).map(paragraphsText).filter(Boolean);
        if (items.length) blocks.push({ type: "list", ordered: n.type === "orderedList", items });
        break;
      }
      case "blockquote": {
        const text = paragraphsText(n);
        if (text) blocks.push({ type: "quote", text });
        break;
      }
      case "callout": {
        const text = paragraphsText(n) || inlineText(n.content);
        const tone = ["info", "sun", "green"].includes(String(n.attrs?.tone))
          ? (n.attrs!.tone as "info" | "sun" | "green")
          : "info";
        const title =
          typeof n.attrs?.title === "string" && n.attrs.title.trim()
            ? n.attrs.title.trim()
            : undefined;
        if (text) blocks.push({ type: "callout", tone, ...(title ? { title } : {}), text });
        break;
      }
      case "image": {
        const src = String(n.attrs?.src ?? "");
        if (!MEDIA.test(src)) break;
        const caption =
          typeof n.attrs?.title === "string" && n.attrs.title.trim()
            ? n.attrs.title.trim()
            : undefined;
        const width = Number(n.attrs?.width) || undefined;
        const height = Number(n.attrs?.height) || undefined;
        blocks.push({
          type: "image",
          src,
          alt: String(n.attrs?.alt ?? ""),
          ...(caption ? { caption } : {}),
          ...(width ? { width } : {}),
          ...(height ? { height } : {}),
        });
        break;
      }
    }
  }
  return blocks;
}

const INLINE_RE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Stored inline syntax → TipTap text nodes. */
export function inlineNodes(input: string): PMNode[] {
  const out: PMNode[] = [];
  let last = 0;
  for (const m of input.matchAll(INLINE_RE)) {
    if (m.index > last) out.push({ type: "text", text: input.slice(last, m.index) });
    if (m[1]) out.push({ type: "text", text: m[1], marks: [{ type: "bold" }] });
    else out.push({ type: "text", text: m[2]!, marks: [{ type: "link", attrs: { href: m[3] } }] });
    last = m.index + m[0].length;
  }
  if (last < input.length) out.push({ type: "text", text: input.slice(last) });
  return out.filter((n) => n.text);
}

const para = (text: string): PMNode => ({ type: "paragraph", content: inlineNodes(text) });

export function blocksToDoc(blocks: (Block | BlockInput)[]): PMDoc {
  const content: PMNode[] = blocks.map((b): PMNode => {
    switch (b.type) {
      case "heading":
        return { type: "heading", attrs: { level: b.level ?? 2 }, content: inlineNodes(b.text) };
      case "paragraph":
        return para(b.text);
      case "list":
        return {
          type: b.ordered ? "orderedList" : "bulletList",
          content: b.items.map((i) => ({ type: "listItem", content: [para(i)] })),
        };
      case "quote":
        return { type: "blockquote", content: [para(b.text)] };
      case "callout":
        return {
          type: "callout",
          attrs: { tone: b.tone ?? "info", title: b.title ?? "" },
          content: [para(b.text)],
        };
      case "image":
        return {
          type: "image",
          attrs: {
            src: b.src,
            alt: b.alt ?? "",
            title: b.caption ?? null,
            width: b.width ?? null,
            height: b.height ?? null,
          },
        };
    }
  });
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}
