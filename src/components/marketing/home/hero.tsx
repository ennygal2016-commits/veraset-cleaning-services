import { ArrowRight, Check, MapPin, RotateCcw, ShieldCheck, Star, UserCheck } from "lucide-react";

import type { HomeContent } from "@/lib/content/home";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const trustIcons = [ShieldCheck, UserCheck, RotateCcw];

export function Hero({
  content,
  ratingLabel,
}: {
  content: HomeContent["hero"];
  ratingLabel: string;
}) {
  return (
    <section aria-labelledby="hero-title" className="pt-10 pb-16 sm:pt-16 sm:pb-24">
      <div className="container-marketing grid grid-cols-1 items-center gap-12 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
        <div className="flex flex-col gap-7">
          <p className="inline-flex w-fit items-center gap-2 rounded-pill bg-green-tint px-3.5 py-1.5 text-sm font-semibold text-green-dark">
            <MapPin aria-hidden className="size-4" /> {content.eyebrow}
          </p>
          <h1
            id="hero-title"
            className="font-display text-[44px] leading-[1.04] font-bold text-ink sm:text-[64px] xl:text-[72px]"
          >
            {content.titleLead}{" "}
            <span className="rounded-xl bg-sun box-decoration-clone px-2.5">
              {content.titleHighlight}
            </span>
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-ink-2 sm:text-xl">{content.intro}</p>
          <form
            action="/book"
            method="get"
            className="flex max-w-xl items-center gap-2 rounded-pill border border-line bg-surface p-2 shadow-raised"
          >
            <label htmlFor="hero-postal" className="sr-only">
              Postal code
            </label>
            <input
              id="hero-postal"
              name="postal"
              autoComplete="postal-code"
              inputMode="text"
              maxLength={7}
              placeholder="Enter your postal code, e.g. P3E 2C5"
              className="min-h-12 min-w-0 flex-1 rounded-pill bg-transparent px-4 text-base text-ink uppercase outline-hidden placeholder:text-ink-muted placeholder:normal-case focus-visible:outline-2 focus-visible:outline-green focus-visible:outline-solid"
            />
            <Button type="submit" size="md" className="max-sm:px-4">
              See my price <ArrowRight />
            </Button>
          </form>
          <ul className="flex flex-wrap gap-x-6 gap-y-3 text-[15px] text-ink-2">
            {content.trust.map((t, i) => {
              const Icon = trustIcons[i % trustIcons.length]!;
              return (
                <li key={t} className="flex items-center gap-2">
                  <Icon aria-hidden className="size-[18px] text-green" /> {t}
                </li>
              );
            })}
          </ul>
        </div>
        <HeroVisual ratingLabel={ratingLabel} />
      </div>
    </section>
  );
}

/** Product preview: the client portal and checklist the visitor will get. Illustrative, decorative. */
function HeroVisual({ ratingLabel }: { ratingLabel: string }) {
  return (
    <div className="relative mx-auto w-full max-w-[520px] lg:max-w-none">
      <p className="sr-only">
        Preview of the client account: your next clean with arrival window and team, a kitchen
        checklist, and ratings after every clean.
      </p>
      <div
        aria-hidden
        className="relative aspect-[480/560] overflow-hidden rounded-[32px] bg-green"
      >
        <div className="absolute -top-[18%] -right-[22%] aspect-square w-[78%] rounded-full bg-sun" />
        <div className="absolute -bottom-[30%] -left-[20%] aspect-square w-[70%] rounded-full border border-surface/20" />
        <p className="eyebrow absolute right-8 bottom-8 left-8 text-on-ink">
          Photo slot — your team at work
        </p>
      </div>
      <div
        aria-hidden
        className="absolute top-[11%] -left-2 w-[74%] rounded-2xl bg-surface p-5 shadow-pop sm:-left-8 sm:p-6"
      >
        <div className="flex items-center justify-between">
          <span className="eyebrow text-[12px] text-ink-2">Next clean</span>
          <span className="rounded-pill bg-green-tint px-2.5 py-0.5 text-xs font-semibold text-green-dark">
            Confirmed
          </span>
        </div>
        <p className="mt-3 font-display text-2xl font-bold text-ink">Thu, Nov 20</p>
        <p className="mt-1 text-[15px] text-ink-2">Arrival 9:00–11:00 am · Bi-weekly</p>
        <div className="mt-4 flex items-center gap-3 border-t border-line pt-4">
          <span className="flex -space-x-2">
            <span className="grid size-8 place-items-center rounded-full bg-sun-tint text-xs font-semibold text-sun-ink ring-2 ring-surface">
              MA
            </span>
            <span className="grid size-8 place-items-center rounded-full bg-green-tint text-xs font-semibold text-green-dark ring-2 ring-surface">
              JR
            </span>
          </span>
          <span className="text-sm text-ink-2">Maria &amp; Jordan</span>
        </div>
      </div>
      <div
        aria-hidden
        className="absolute top-[45%] -right-2 w-[66%] rounded-2xl bg-surface p-5 shadow-pop sm:-right-6"
      >
        <p className="eyebrow text-[12px] text-ink-2">Kitchen checklist</p>
        <ul className="mt-3 flex flex-col gap-2.5 text-[15px] text-ink">
          {[
            ["Counters & backsplash", true],
            ["Inside microwave", true],
            ["Inside oven (add-on)", false],
          ].map(([label, done]) => (
            <li
              key={String(label)}
              className={cn("flex items-center gap-3", !done && "text-ink-muted")}
            >
              <span
                className={cn(
                  "grid size-5 place-items-center rounded-[6px] border-[1.5px]",
                  done ? "border-green bg-green text-white" : "border-line-strong",
                )}
              >
                {done && <Check className="size-3.5" strokeWidth={3} />}
              </span>
              {label}
            </li>
          ))}
        </ul>
      </div>
      <div className="absolute bottom-[14%] left-[6%] flex max-w-[78%] items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-on-ink shadow-float">
        <Star aria-hidden className="size-6 shrink-0 fill-sun text-sun" />
        <span className="flex flex-col">
          <span className="font-semibold">Rated after every clean</span>
          <span className="text-[13px] text-on-ink-muted">{ratingLabel}</span>
        </span>
      </div>
    </div>
  );
}
