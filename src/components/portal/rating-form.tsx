"use client";

import * as React from "react";
import { Check, ExternalLink, Star } from "lucide-react";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { rateAction } from "@/server/actions/portal-bookings";

const POSITIVE = [
  "On time",
  "Spotless kitchen",
  "Sparkling bathrooms",
  "Friendly team",
  "Great attention to detail",
  "Respectful of my home",
];
const NEGATIVE = ["Missed areas", "Arrived late", "Rushed", "Something damaged", "Communication"];
const TIPS = [0, 1000, 2000, 3000];
const WORDS = ["", "Poor", "Fair", "OK", "Good", "Excellent"];

/** 1–5 stars (radio group), tag chips, comment, optional tip. */
export function RatingForm({ jobId, canTip }: { jobId: string; canTip: boolean }) {
  const [rating, setRating] = React.useState(0);
  const [tags, setTags] = React.useState<string[]>([]);
  const [comment, setComment] = React.useState("");
  const [tip, setTip] = React.useState(0);
  const [publish, setPublish] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<{
    ticketNumber: number | null;
    googleReviewUrl: string | null;
    tip: string;
  } | null>(null);
  const [pending, start] = React.useTransition();
  const chips = rating && rating <= 3 ? NEGATIVE : POSITIVE;

  if (result) {
    return (
      <div role="status" className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-lg font-semibold text-green-dark">
          <Check aria-hidden className="size-5" /> Thanks for your feedback!
        </p>
        {result.ticketNumber && (
          <p className="text-ink-2">
            We&apos;re sorry it wasn&apos;t right. We opened re-clean request{" "}
            <strong>T-{result.ticketNumber}</strong> and the office will contact you shortly.
          </p>
        )}
        {result.tip === "charged" && <p className="text-ink-2">Your tip goes 100% to your team.</p>}
        {result.tip === "pending" && (
          <p className="text-ink-2">
            Your tip is noted — we&apos;ll collect it with your next invoice.
          </p>
        )}
        {result.tip === "failed" && (
          <p className="text-coral">
            We couldn&apos;t charge the tip to your card. The office will follow up.
          </p>
        )}
        {result.googleReviewUrl && (
          <Button asChild className="self-start">
            <a href={result.googleReviewUrl} target="_blank" rel="noopener noreferrer">
              Leave a Google review <ExternalLink />
            </a>
          </Button>
        )}
      </div>
    );
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rating) return setError("Choose a star rating.");
    start(async () => {
      const r = await rateAction(jobId, {
        rating,
        tags,
        comment,
        tipCents: tip,
        publishConsent: publish,
      });
      if (!r.ok) return setError(r.error);
      // No router.refresh(): the server view would replace this confirmation (and the review link).
      setResult(r);
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <fieldset>
        <legend className="mb-2 font-semibold text-ink">How was your clean?</legend>
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className="cursor-pointer rounded-full p-1.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-green"
            >
              <input
                type="radio"
                name="rating"
                value={n}
                checked={rating === n}
                onChange={() => (setRating(n), setTags([]))}
                className="sr-only"
              />
              <Star
                aria-hidden
                className={cn("size-9", n <= rating ? "fill-sun text-sun" : "text-line-strong")}
              />
              <span className="sr-only">
                {n} star{n === 1 ? "" : "s"} — {WORDS[n]}
              </span>
            </label>
          ))}
          {rating > 0 && <span className="ml-2 font-semibold text-ink">{WORDS[rating]}</span>}
        </div>
      </fieldset>

      {rating > 0 && (
        <fieldset>
          <legend className="mb-2 font-semibold text-ink">
            {rating <= 3 ? "What went wrong?" : "What stood out?"}
          </legend>
          <div className="flex flex-wrap gap-2">
            {chips.map((t) => {
              const on = tags.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t])}
                  className={cn(
                    "min-h-11 cursor-pointer rounded-pill border px-4 text-[15px] font-medium",
                    on
                      ? "border-green bg-green-tint text-green-dark"
                      : "border-line-strong text-ink",
                  )}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <label className="flex flex-col gap-2 font-semibold text-ink">
        Comments (optional)
        <Textarea
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={2000}
        />
      </label>

      {rating >= 4 && comment.trim() && (
        <label className="flex min-h-11 items-start gap-3 text-[15px] text-ink-2">
          <input
            type="checkbox"
            checked={publish}
            onChange={(e) => setPublish(e.target.checked)}
            className="mt-1 size-5 accent-green"
          />
          <span>
            Brightnest may publish my comment on its website with my first name and last initial.
          </span>
        </label>
      )}

      {canTip && rating >= 4 && (
        <fieldset>
          <legend className="mb-2 font-semibold text-ink">
            Add a tip for your team (optional)
          </legend>
          <div className="flex flex-wrap gap-2">
            {TIPS.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tip === t}
                onClick={() => setTip(t)}
                className={cn(
                  "min-h-11 min-w-20 cursor-pointer rounded-pill border px-4 font-semibold",
                  tip === t
                    ? "border-green bg-green-tint text-green-dark"
                    : "border-line-strong text-ink",
                )}
              >
                {t ? formatCents(t) : "No tip"}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-ink-muted">
            Charged to your card on file. 100% goes to your cleaners.
          </p>
        </fieldset>
      )}

      {rating > 0 && rating <= 3 && (
        <p className="rounded-option bg-sun-tint px-4 py-3 text-sun-ink">
          We&apos;ll open a re-clean request so we can make it right.
        </p>
      )}
      {error && (
        <p role="alert" className="font-medium text-coral">
          {error}
        </p>
      )}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? "Sending…" : "Submit rating"}
      </Button>
    </form>
  );
}
