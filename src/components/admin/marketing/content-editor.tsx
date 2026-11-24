"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import type { BlockInput } from "@/lib/content/blocks";
import { slugify, type PublishAction } from "@/lib/marketing/publishing";
import {
  deleteContentAction,
  saveCityAction,
  savePageAction,
  savePostAction,
} from "@/server/actions/marketing";

import { MediaPicker } from "./media-picker";
import { PublishBar } from "./publish-bar";
import { RichTextEditor } from "./rich-text-editor";
import { SeoFields } from "./seo-fields";
import { dangerBtn, inputClass, labelClass, secondaryBtn, textareaClass } from "./ui";

export type ContentKind = "page" | "post" | "city";
export type ContentValues = {
  id?: string;
  title: string;
  slug: string;
  body: unknown;
  seoTitle: string;
  seoDescription: string;
  status: string;
  publishedAt: string | null;
  // post
  excerpt?: string;
  category?: string;
  tags?: string;
  authorName?: string;
  coverImageId?: string;
  coverImageAlt?: string;
  // city
  headline?: string;
  intro?: string;
  neighbourhoods?: string;
  active?: boolean;
};

const BASE: Record<ContentKind, { list: string; prefix: string; noun: string }> = {
  page: { list: "/admin/marketing/pages", prefix: "/", noun: "page" },
  post: { list: "/admin/marketing/blog", prefix: "/cleaning-resources/", noun: "post" },
  city: { list: "/admin/marketing/cities", prefix: "/service-areas/", noun: "city page" },
};

export function ContentEditor({
  kind,
  initial,
  appUrl,
  slugLocked = false,
  deletable = true,
}: {
  kind: ContentKind;
  initial: ContentValues;
  appUrl: string;
  slugLocked?: boolean;
  deletable?: boolean;
}) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [slugTouched, setSlugTouched] = React.useState(Boolean(initial.id));
  const [error, setError] = React.useState<{ text: string; field?: string } | null>(null);
  const [pending, start] = React.useTransition();
  const [coverPicking, setCoverPicking] = React.useState(false);
  const isHome = kind === "page" && v.slug === "home";
  const [json, setJson] = React.useState(isHome ? JSON.stringify(initial.body, null, 2) : "");
  const set = <K extends keyof ContentValues>(k: K, val: ContentValues[K]) =>
    setV((s) => ({ ...s, [k]: val }));
  const path = isHome ? "/" : `${BASE[kind].prefix}${v.slug}`;
  const url = `${appUrl.replace(/\/$/, "")}${path}`;

  const save = (action: PublishAction, at?: string) => {
    setError(null);
    let body: unknown = v.body;
    if (isHome) {
      try {
        body = JSON.parse(json);
      } catch {
        return setError({ text: "The home page content isn't valid JSON.", field: "blocks" });
      }
    }
    const common = {
      title: v.title,
      slug: v.slug,
      seoTitle: v.seoTitle,
      seoDescription: v.seoDescription,
      action,
      publishAt: at ?? "",
    };
    start(async () => {
      const r =
        kind === "page"
          ? await savePageAction({ ...common, id: v.id, blocks: body })
          : kind === "post"
            ? await savePostAction({
                ...common,
                id: v.id,
                body,
                excerpt: v.excerpt,
                category: v.category,
                tags: (v.tags ?? "")
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
                authorName: v.authorName,
                coverImageId: v.coverImageId,
                coverImageAlt: v.coverImageAlt,
              })
            : await saveCityAction({
                id: v.id,
                name: v.title,
                slug: v.slug,
                headline: v.headline,
                intro: v.intro,
                neighbourhoods: (v.neighbourhoods ?? "")
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
                body,
                active: v.active ?? true,
                seoTitle: v.seoTitle,
                seoDescription: v.seoDescription,
                action,
                publishAt: at ?? "",
              });
      if (!r.ok) return setError({ text: r.error, field: "field" in r ? r.field : undefined });
      toast.success(
        r.status === "PUBLISHED"
          ? "Published — the live page is updated"
          : r.status === "SCHEDULED"
            ? "Scheduled"
            : "Saved",
      );
      setV((s) => ({
        ...s,
        id: r.id,
        status: r.status,
        publishedAt:
          action === "schedule"
            ? (at ?? null)
            : r.status === "PUBLISHED"
              ? (s.publishedAt ?? new Date().toISOString())
              : s.publishedAt,
      }));
      if (!v.id) router.replace(`${BASE[kind].list}/${r.id}`);
      else router.refresh();
    });
  };

  const remove = () => {
    if (!v.id || !window.confirm(`Delete this ${BASE[kind].noun}? It disappears from the website.`))
      return;
    start(async () => {
      const r = await deleteContentAction(kind, v.id!);
      if (!r.ok) return setError({ text: r.error });
      toast.success("Deleted");
      router.push(BASE[kind].list);
    });
  };

  const fieldErr = (f: string) =>
    error?.field === f ? { "aria-invalid": true as const, "aria-describedby": "editor-error" } : {};
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="flex flex-col gap-5">
        <label className={labelClass}>
          {kind === "city" ? "City name" : "Title"}
          <input
            className={`${inputClass} text-lg`}
            value={v.title}
            onChange={(e) => {
              set("title", e.target.value);
              if (!slugTouched && !slugLocked) set("slug", slugify(e.target.value));
            }}
            {...fieldErr(kind === "city" ? "name" : "title")}
          />
        </label>
        {!isHome && (
          <label className={labelClass}>
            Address
            <span className="flex items-center gap-1">
              <span className="text-ink-muted">{BASE[kind].prefix}</span>
              <input
                className={inputClass}
                value={v.slug}
                disabled={slugLocked}
                onChange={(e) => (setSlugTouched(true), set("slug", e.target.value.toLowerCase()))}
                {...fieldErr("slug")}
              />
            </span>
          </label>
        )}
        {kind === "city" && (
          <>
            <label className={labelClass}>
              Headline
              <input
                className={inputClass}
                value={v.headline ?? ""}
                onChange={(e) => set("headline", e.target.value)}
                placeholder={`Cleaning Services in ${v.title || "…"}`}
              />
            </label>
            <label className={labelClass}>
              Intro
              <textarea
                className={textareaClass}
                rows={3}
                value={v.intro ?? ""}
                onChange={(e) => set("intro", e.target.value)}
                maxLength={600}
              />
            </label>
            <label className={labelClass}>
              Neighbourhoods (comma separated)
              <input
                className={inputClass}
                value={v.neighbourhoods ?? ""}
                onChange={(e) => set("neighbourhoods", e.target.value)}
              />
            </label>
          </>
        )}
        {kind === "post" && (
          <>
            <label className={labelClass}>
              Excerpt
              <textarea
                className={textareaClass}
                rows={2}
                value={v.excerpt ?? ""}
                onChange={(e) => set("excerpt", e.target.value)}
                maxLength={300}
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className={labelClass}>
                Category
                <input
                  className={inputClass}
                  value={v.category ?? ""}
                  onChange={(e) => set("category", e.target.value)}
                />
              </label>
              <label className={labelClass}>
                Tags (comma separated)
                <input
                  className={inputClass}
                  value={v.tags ?? ""}
                  onChange={(e) => set("tags", e.target.value)}
                />
              </label>
              <label className={labelClass}>
                Author
                <input
                  className={inputClass}
                  value={v.authorName ?? ""}
                  onChange={(e) => set("authorName", e.target.value)}
                />
              </label>
            </div>
          </>
        )}
        <div className="flex flex-col gap-1.5">
          <span id="body-label" className="text-sm font-semibold text-ink-2">
            {isHome
              ? "Home page content (JSON)"
              : kind === "city"
                ? "Page content (below the neighbourhoods)"
                : "Content"}
          </span>
          {isHome ? (
            <textarea
              aria-labelledby="body-label"
              className={`${textareaClass} font-mono text-[13px]`}
              rows={24}
              value={json}
              onChange={(e) => setJson(e.target.value)}
              {...fieldErr("blocks")}
            />
          ) : (
            <RichTextEditor
              label="Content"
              initial={(Array.isArray(v.body) ? v.body : []) as BlockInput[]}
              onChange={(b) => set("body", b)}
            />
          )}
        </div>
        {error && (
          <p id="editor-error" role="alert" className="font-medium text-coral">
            {error.text}
          </p>
        )}
      </div>
      <aside className="flex flex-col gap-5">
        <PublishBar
          status={v.status}
          publishedAt={v.publishedAt}
          pending={pending}
          onSave={save}
          liveUrl={v.id ? path : null}
          canArchive={!isHome}
        />
        {kind === "city" && (
          <label className="flex min-h-11 items-center gap-3 rounded-card-admin border border-line bg-surface px-5 text-[15px] text-ink">
            <input
              type="checkbox"
              checked={v.active ?? true}
              onChange={(e) => set("active", e.target.checked)}
              className="size-5 accent-green"
            />
            City is active (shown on the site and bookable when a zone covers it)
          </label>
        )}
        {kind === "post" && (
          <div className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5">
            <span className="font-display text-lg font-bold text-ink">Cover image</span>
            {v.coverImageId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/media/${v.coverImageId}`}
                alt=""
                className="aspect-video w-full rounded-lg object-cover"
              />
            ) : (
              <p className="text-sm text-ink-2">No cover image.</p>
            )}
            <button type="button" className={secondaryBtn} onClick={() => setCoverPicking(true)}>
              {v.coverImageId ? "Change image" : "Choose image"}
            </button>
            <MediaPicker
              open={coverPicking}
              onOpenChange={setCoverPicking}
              onPick={(m) => (
                setV((s) => ({
                  ...s,
                  coverImageId: m.id,
                  coverImageAlt: s.coverImageAlt || m.alt,
                })),
                setCoverPicking(false)
              )}
            />
            <label className={labelClass}>
              Cover alt text
              <input
                className={inputClass}
                value={v.coverImageAlt ?? ""}
                onChange={(e) => set("coverImageAlt", e.target.value)}
              />
            </label>
          </div>
        )}
        <SeoFields
          title={v.seoTitle}
          description={v.seoDescription}
          onTitle={(x) => set("seoTitle", x)}
          onDescription={(x) => set("seoDescription", x)}
          url={url}
          fallbackTitle={v.title || "Untitled"}
        />
        {v.id && deletable && (
          <button type="button" className={dangerBtn} onClick={remove} disabled={pending}>
            Delete {BASE[kind].noun}
          </button>
        )}
      </aside>
    </div>
  );
}
