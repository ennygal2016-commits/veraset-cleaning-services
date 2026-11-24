import { Star } from "lucide-react";

import type { ReviewCard as Review } from "@/server/services/content/community";
import { cn } from "@/lib/utils";

const tones = [
  "bg-sun-tint text-sun-ink",
  "bg-green-tint text-green-dark",
  "bg-blue-tint text-blue",
];

export function ReviewCard({ review, index = 0 }: { review: Review; index?: number }) {
  return (
    <figure className="flex h-full flex-col gap-5 rounded-card bg-ground p-7">
      <div
        className="flex gap-1 text-sun-ink"
        role="img"
        aria-label={`${review.rating} out of 5 stars`}
      >
        {Array.from({ length: 5 }, (_, i) => (
          <Star
            key={i}
            aria-hidden
            className={cn(
              "size-[18px]",
              i < review.rating ? "fill-sun text-sun-ink" : "text-line-strong",
            )}
          />
        ))}
      </div>
      <blockquote className="flex-1 text-[17px] leading-relaxed text-ink">{review.body}</blockquote>
      <figcaption className="flex items-center gap-3">
        <span
          aria-hidden
          className={cn(
            "grid size-10 place-items-center rounded-full font-semibold",
            tones[index % tones.length],
          )}
        >
          {review.author.replace(/[^A-Za-z]/g, "").charAt(0) || "·"}
        </span>
        <span className="flex flex-col">
          <span className="font-semibold text-ink">{review.author}</span>
          <span className="text-sm text-ink-muted">
            {[review.service, review.location].filter(Boolean).join(" · ")}
          </span>
        </span>
      </figcaption>
    </figure>
  );
}
