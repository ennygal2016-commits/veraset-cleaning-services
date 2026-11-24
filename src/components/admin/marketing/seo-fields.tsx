"use client";

import { snippetPreview, SNIPPET_DESCRIPTION_MAX, SNIPPET_TITLE_MAX } from "@/lib/marketing/rules";
import { cn } from "@/lib/utils";

import { inputClass, labelClass, textareaClass } from "./ui";

/** SEO title + meta description with live counters and a Google result preview. */
export function SeoFields({
  title,
  description,
  onTitle,
  onDescription,
  url,
  fallbackTitle,
}: {
  title: string;
  description: string;
  onTitle: (v: string) => void;
  onDescription: (v: string) => void;
  url: string;
  fallbackTitle: string;
}) {
  const s = snippetPreview({ title: title || fallbackTitle, description, url });
  const count = (n: number, max: number, short = false) => (
    <span
      className={cn(
        "text-xs font-medium tabular-nums",
        n > max ? "text-coral" : short ? "text-sun-ink" : "text-ink-muted",
      )}
    >
      {n}/{max}
    </span>
  );
  return (
    <fieldset className="flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5">
      <legend className="px-1 font-display text-lg font-bold text-ink">Search engines</legend>
      <label className={labelClass}>
        <span className="flex items-center justify-between">
          SEO title {count(title.length, SNIPPET_TITLE_MAX)}
        </span>
        <input
          className={inputClass}
          value={title}
          onChange={(e) => onTitle(e.target.value)}
          maxLength={70}
          placeholder={fallbackTitle}
        />
      </label>
      <label className={labelClass}>
        <span className="flex items-center justify-between">
          Meta description{" "}
          {count(description.length, SNIPPET_DESCRIPTION_MAX, s.descriptionTooShort)}
        </span>
        <textarea
          className={textareaClass}
          rows={3}
          value={description}
          onChange={(e) => onDescription(e.target.value)}
          maxLength={200}
        />
      </label>
      <div
        aria-label="Google result preview"
        role="figure"
        className="rounded-card-admin border border-line bg-admin-ground p-4"
        data-testid="snippet-preview"
      >
        <p className="text-xs font-semibold text-ink-muted">Google preview</p>
        <p className="mt-2 truncate text-[13px] text-ink-2">{s.crumb}</p>
        <p className="text-[19px] leading-snug text-blue">{s.title}</p>
        <p className="text-[14px] leading-snug text-ink-2">
          {s.description || (
            <em className="text-ink-muted">
              Google will pick text from the page. Write a description to control it.
            </em>
          )}
        </p>
        {(s.titleTooLong || s.descriptionTooLong) && (
          <p className="mt-2 text-xs text-coral">
            Google will cut this off. Keep titles under {SNIPPET_TITLE_MAX} and descriptions under{" "}
            {SNIPPET_DESCRIPTION_MAX} characters.
          </p>
        )}
      </div>
    </fieldset>
  );
}
