"use client";

import * as React from "react";
import { EditorContent, mergeAttributes, Node, useEditor, type Editor } from "@tiptap/react";
import Image from "@tiptap/extension-image";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Heading2,
  Heading3,
  ImageIcon,
  Info,
  Link2,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Undo2,
} from "lucide-react";

import type { BlockInput } from "@/lib/content/blocks";
import { blocksToDoc, docToBlocks, type PMDoc } from "@/lib/content/tiptap";
import { cn } from "@/lib/utils";

import { MediaPicker, type PickedMedia } from "./media-picker";

/** Callout box (stored as a "callout" block). */
const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "paragraph+",
  defining: true,
  addAttributes: () => ({ tone: { default: "info" }, title: { default: "" } }),
  parseHTML: () => [{ tag: "aside[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "aside",
    mergeAttributes(HTMLAttributes, {
      "data-callout": "",
      class: "rounded-2xl bg-blue-tint px-4 py-3 my-2",
    }),
    0,
  ],
});

const MediaImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), width: { default: null }, height: { default: null } };
  },
});

type Props = { initial: BlockInput[]; onChange: (blocks: BlockInput[]) => void; label: string };

/**
 * Rich text for blog posts, pages and city pages. Authoring only: the document is converted to
 * content blocks on every change (headings, paragraphs with bold/links, lists, quotes, callouts and
 * media-library images); that is what gets saved and rendered.
 */
export function RichTextEditor({ initial, onChange, label }: Props) {
  const [picking, setPicking] = React.useState(false);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        italic: false,
        strike: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        underline: false,
        link: { openOnClick: false, autolink: true, protocols: ["https", "mailto", "tel"] },
      }),
      Callout,
      MediaImage.configure({ inline: false, allowBase64: false }),
    ],
    content: blocksToDoc(initial),
    editorProps: {
      attributes: {
        class:
          "prose-editor min-h-72 px-4 py-3 text-[16px] leading-relaxed text-ink focus:outline-none",
        "aria-label": label,
        "aria-multiline": "true",
        role: "textbox",
      },
    },
    onUpdate: ({ editor: e }) => onChange(docToBlocks(e.getJSON() as PMDoc)),
  });

  const insertImage = (m: PickedMedia) => {
    editor
      ?.chain()
      .focus()
      .setImage({ src: m.src, alt: m.alt, title: undefined })
      .updateAttributes("image", { width: m.width, height: m.height })
      .run();
    setPicking(false);
  };

  return (
    <div className="rounded-card-admin border border-line-strong bg-surface focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-green">
      {editor && <Toolbar editor={editor} onImage={() => setPicking(true)} />}
      <EditorContent editor={editor} />
      <MediaPicker open={picking} onOpenChange={setPicking} onPick={insertImage} />
    </div>
  );
}

function Toolbar({ editor, onImage }: { editor: Editor; onImage: () => void }) {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => {
    editor.on("transaction", force);
    return () => void editor.off("transaction", force);
  }, [editor]);
  const btn = (
    label: string,
    Icon: React.ComponentType<{ className?: string }>,
    active: boolean,
    run: () => void,
  ) => (
    <button
      key={label}
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={cn(
        "inline-flex size-11 items-center justify-center rounded-input text-ink-2 hover:bg-admin-ground hover:text-ink focus-visible:outline-2 focus-visible:outline-green",
        active && "bg-green-tint text-green-dark",
      )}
    >
      <Icon className="size-5" />
    </button>
  );
  const link = () => {
    const prev = editor.getAttributes("link").href as string | undefined;
    const href = window.prompt("Link address (/page, https://…, mailto:, tel:)", prev ?? "");
    if (href === null) return;
    if (!href.trim()) return void editor.chain().focus().unsetLink().run();
    if (!/^(\/(?!\/)|https:\/\/|mailto:|tel:)/i.test(href.trim()))
      return window.alert("Use a site path like /pricing, or an https:// address.");
    editor.chain().focus().extendMarkRange("link").setLink({ href: href.trim() }).run();
  };
  const toggleCallout = () => {
    if (editor.isActive("callout")) editor.chain().focus().lift("callout").run();
    else editor.chain().focus().wrapIn("callout").run();
  };
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="flex flex-wrap gap-0.5 border-b border-line p-1"
    >
      {btn("Heading", Heading2, editor.isActive("heading", { level: 2 }), () =>
        editor.chain().focus().toggleHeading({ level: 2 }).run(),
      )}
      {btn("Subheading", Heading3, editor.isActive("heading", { level: 3 }), () =>
        editor.chain().focus().toggleHeading({ level: 3 }).run(),
      )}
      {btn("Bold", Bold, editor.isActive("bold"), () => editor.chain().focus().toggleBold().run())}
      {btn("Link", Link2, editor.isActive("link"), link)}
      {btn("Bulleted list", List, editor.isActive("bulletList"), () =>
        editor.chain().focus().toggleBulletList().run(),
      )}
      {btn("Numbered list", ListOrdered, editor.isActive("orderedList"), () =>
        editor.chain().focus().toggleOrderedList().run(),
      )}
      {btn("Quote", Quote, editor.isActive("blockquote"), () =>
        editor.chain().focus().toggleBlockquote().run(),
      )}
      {btn("Callout box", Info, editor.isActive("callout"), toggleCallout)}
      {btn("Insert image", ImageIcon, false, onImage)}
      <span className="mx-1 w-px self-stretch bg-line" aria-hidden />
      {btn("Undo", Undo2, false, () => editor.chain().focus().undo().run())}
      {btn("Redo", Redo2, false, () => editor.chain().focus().redo().run())}
    </div>
  );
}
