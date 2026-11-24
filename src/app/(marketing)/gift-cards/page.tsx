import { Gift } from "lucide-react";

import { GiftCardForm } from "@/components/marketing/forms/gift-card-form";
import { PageHero } from "@/components/marketing/page-hero";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 3600;

export const metadata = pageMetadata({
  title: "Cleaning Gift Cards",
  description:
    "Give the gift of a spotless home. Emailed instantly, redeemable on any Brightnest clean in Sudbury and surrounding communities.",
  path: "/gift-cards",
});

export default function GiftCardsPage() {
  return (
    <>
      <PageHero
        crumbs={[{ name: "Gift cards", path: "/gift-cards" }]}
        eyebrow="Gift cards"
        title="Give someone a spotless home"
        intro="Emailed straight to them with your message. They enter the code when they book, and the balance comes off their invoice."
      />
      <div className="container-marketing grid gap-10 pb-[104px] lg:grid-cols-[1.6fr_1fr]">
        <div className="rounded-card border border-line bg-surface p-6 sm:p-10">
          <GiftCardForm />
        </div>
        <aside
          aria-label="How gift cards work"
          className="flex flex-col gap-4 self-start rounded-card bg-green-tint p-8"
        >
          <Gift aria-hidden className="size-8 text-green-dark" />
          <h2 className="font-display text-2xl font-bold text-ink">How it works</h2>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-ink-2">
            <li>Pick an amount from $25 to $1,000.</li>
            <li>We email the code to them with your message.</li>
            <li>They book online and enter the code at checkout.</li>
            <li>Any unused balance stays on the card for next time.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}
