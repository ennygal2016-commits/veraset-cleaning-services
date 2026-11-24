"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { saveServicePageAction } from "@/server/actions/marketing";

import { SeoFields } from "./seo-fields";
import { inputClass, labelClass, primaryBtn, textareaClass } from "./ui";

type Values = {
  id: string;
  name: string;
  slug: string;
  eyebrow: string;
  heroTitle: string;
  heroIntro: string;
  cardDescription: string;
  description: string;
  ctaTitle: string;
  ctaText: string;
  seoTitle: string;
  seoDescription: string;
  typicalHoursMin: number | null;
  typicalHoursMax: number | null;
};

const FIELDS: { key: keyof Values; label: string; rows?: number; max: number }[] = [
  { key: "eyebrow", label: "Eyebrow (small text above the title)", max: 80 },
  { key: "heroTitle", label: "Page title", max: 150 },
  { key: "heroIntro", label: "Intro", rows: 3, max: 600 },
  { key: "cardDescription", label: "Card text (services grid)", rows: 2, max: 300 },
  { key: "description", label: "Long description", rows: 5, max: 2000 },
  { key: "ctaTitle", label: "Call-to-action title", max: 150 },
  { key: "ctaText", label: "Call-to-action text", rows: 2, max: 300 },
];

/** Marketing copy for /cleaning-services/{slug}. Saving updates the live page right away. */
export function ServicePageForm({ initial, appUrl }: { initial: Values; appUrl: string }) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((s) => ({ ...s, [k]: val }));
  const num = (s: string) =>
    s === "" ? null : Math.max(0, Math.min(24, Number.parseInt(s, 10) || 0));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await saveServicePageAction({
        id: v.id,
        eyebrow: v.eyebrow,
        heroTitle: v.heroTitle,
        heroIntro: v.heroIntro,
        cardDescription: v.cardDescription,
        description: v.description,
        ctaTitle: v.ctaTitle,
        ctaText: v.ctaText,
        seoTitle: v.seoTitle,
        seoDescription: v.seoDescription,
        typicalHoursMin: v.typicalHoursMin,
        typicalHoursMax: v.typicalHoursMax,
      });
      if (!r.ok) return setError(r.error);
      toast.success("Saved — the service page is updated");
      router.refresh();
    });
  };

  return (
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="flex flex-col gap-4">
        {FIELDS.map((f) => (
          <label key={f.key} className={labelClass}>
            {f.label}
            {f.rows ? (
              <textarea
                className={textareaClass}
                rows={f.rows}
                maxLength={f.max}
                value={String(v[f.key] ?? "")}
                onChange={(e) => set(f.key, e.target.value as never)}
              />
            ) : (
              <input
                className={inputClass}
                maxLength={f.max}
                value={String(v[f.key] ?? "")}
                onChange={(e) => set(f.key, e.target.value as never)}
              />
            )}
          </label>
        ))}
        <div className="grid max-w-md grid-cols-2 gap-4">
          <label className={labelClass}>
            Typical hours (min)
            <input
              className={inputClass}
              inputMode="numeric"
              value={v.typicalHoursMin ?? ""}
              onChange={(e) => set("typicalHoursMin", num(e.target.value))}
            />
          </label>
          <label className={labelClass}>
            Typical hours (max)
            <input
              className={inputClass}
              inputMode="numeric"
              value={v.typicalHoursMax ?? ""}
              onChange={(e) => set("typicalHoursMax", num(e.target.value))}
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="font-medium text-coral">
            {error}
          </p>
        )}
      </div>
      <aside className="flex flex-col gap-5">
        <div className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5">
          <p className="text-sm text-ink-2">
            Prices, add-ons and booking options are in Settings → Pricing.
          </p>
          <button type="submit" className={primaryBtn} disabled={pending}>
            {pending ? "Saving…" : "Save and update the page"}
          </button>
          <a
            href={`/cleaning-services/${v.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-semibold text-green underline"
          >
            View live page
          </a>
        </div>
        <SeoFields
          title={v.seoTitle}
          description={v.seoDescription}
          onTitle={(x) => set("seoTitle", x)}
          onDescription={(x) => set("seoDescription", x)}
          url={`${appUrl}/cleaning-services/${v.slug}`}
          fallbackTitle={v.heroTitle || v.name}
        />
      </aside>
    </form>
  );
}
