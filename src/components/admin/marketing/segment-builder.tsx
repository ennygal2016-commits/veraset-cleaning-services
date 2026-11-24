"use client";

import * as React from "react";

import type { SegmentRules } from "@/lib/marketing/segments";
import { previewAudienceAction } from "@/server/actions/marketing-growth";

import { inputClass, labelClass } from "./ui";

const FREQS = [
  ["WEEKLY", "Weekly"],
  ["BIWEEKLY", "Bi-weekly"],
  ["EVERY_4_WEEKS", "Every 4 weeks"],
  ["MONTHLY", "Monthly"],
] as const;
type Preview =
  | { ok: true; count: number; withoutConsent: number; sample: string[]; description: string }
  | { ok: false; error: string };

/** Audience rules with a live count. Consent is applied on top of every rule (CASL). */
export function SegmentBuilder({
  rules,
  onChange,
  cities,
  disabled,
}: {
  rules: SegmentRules;
  onChange: (r: SegmentRules) => void;
  cities: { id: string; name: string }[];
  disabled?: boolean;
}) {
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [, start] = React.useTransition();
  const key = JSON.stringify(rules);
  React.useEffect(() => {
    const t = setTimeout(
      () => start(async () => setPreview(await previewAudienceAction(JSON.parse(key)))),
      350,
    );
    return () => clearTimeout(t);
  }, [key]);
  const set = <K extends keyof SegmentRules>(k: K, v: SegmentRules[K]) =>
    onChange({ ...rules, [k]: v });
  const toggle = <T extends string>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const days = (s: string) =>
    s.trim() === "" ? null : Math.max(1, Math.min(3650, Number.parseInt(s, 10) || 1));
  const box = "flex min-h-11 items-center gap-3 text-[15px] text-ink";

  return (
    <fieldset
      disabled={disabled}
      className="flex flex-col gap-5 rounded-card-admin border border-line bg-surface p-5"
    >
      <legend className="px-1 font-display text-lg font-bold text-ink">Audience</legend>
      <div className="grid gap-5 md:grid-cols-2">
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-ink-2">Client type</legend>
          {(["RESIDENTIAL", "COMMERCIAL"] as const).map((t) => (
            <label key={t} className={box}>
              <input
                type="checkbox"
                className="size-5 accent-green"
                checked={rules.clientTypes.includes(t)}
                onChange={() => set("clientTypes", toggle(rules.clientTypes, t))}
              />
              {t === "RESIDENTIAL" ? "Homes" : "Businesses"}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-ink-2">Recurring plan</legend>
          {(
            [
              ["any", "Any"],
              ["active", "Has an active plan"],
              ["none", "No active plan"],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className={box}>
              <input
                type="radio"
                name="plan"
                className="size-5 accent-green"
                checked={rules.plan === k}
                onChange={() => set("plan", k)}
              />
              {l}
            </label>
          ))}
        </fieldset>
        {rules.plan === "active" && (
          <fieldset>
            <legend className="mb-1 text-sm font-semibold text-ink-2">
              Plan frequency (none = any)
            </legend>
            {FREQS.map(([k, l]) => (
              <label key={k} className={box}>
                <input
                  type="checkbox"
                  className="size-5 accent-green"
                  checked={rules.frequencies.includes(k)}
                  onChange={() => set("frequencies", toggle(rules.frequencies, k))}
                />
                {l}
              </label>
            ))}
          </fieldset>
        )}
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-ink-2">History</legend>
          <label className={box}>
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={rules.oneTimeOnly}
              onChange={(e) => set("oneTimeOnly", e.target.checked)}
            />
            One-time clients only (never had a plan)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Not seen in (days)
              <input
                className={inputClass}
                inputMode="numeric"
                value={rules.notSeenDays ?? ""}
                onChange={(e) => set("notSeenDays", days(e.target.value))}
              />
            </label>
            <label className={labelClass}>
              Cleaned in the last (days)
              <input
                className={inputClass}
                inputMode="numeric"
                value={rules.seenWithinDays ?? ""}
                onChange={(e) => set("seenWithinDays", days(e.target.value))}
              />
            </label>
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-ink-2">
            Cities (none = everywhere)
          </legend>
          <div className="grid max-h-48 grid-cols-2 overflow-y-auto">
            {cities.map((c) => (
              <label key={c.id} className={box}>
                <input
                  type="checkbox"
                  className="size-5 accent-green"
                  checked={rules.cityIds.includes(c.id)}
                  onChange={() => set("cityIds", toggle(rules.cityIds, c.id))}
                />
                {c.name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={labelClass}>
          Client tags (comma separated, any match)
          <input
            className={inputClass}
            defaultValue={rules.tags.join(", ")}
            onBlur={(e) =>
              set(
                "tags",
                e.target.value
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
              )
            }
          />
        </label>
      </div>
      <div
        role="status"
        aria-live="polite"
        className="rounded-card-admin bg-green-tint px-4 py-3 text-[15px] text-green-dark"
        data-testid="audience-preview"
      >
        {!preview ? (
          "Counting…"
        ) : preview.ok ? (
          <>
            <strong className="text-ink" data-count={preview.count}>
              {preview.count} {preview.count === 1 ? "person" : "people"}
            </strong>{" "}
            will get this — {preview.description}.
            {preview.withoutConsent > 0 && (
              <span className="block text-sm text-ink-2">
                {preview.withoutConsent} more match but haven&apos;t agreed to marketing email (or
                unsubscribed), so they&apos;re excluded.
              </span>
            )}
            {preview.sample.length > 0 && (
              <span className="block text-sm text-ink-2">e.g. {preview.sample.join(", ")}</span>
            )}
          </>
        ) : (
          <span className="text-coral">{preview.error}</span>
        )}
      </div>
    </fieldset>
  );
}
