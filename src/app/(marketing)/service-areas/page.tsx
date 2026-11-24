import type { Metadata } from "next";

import { CtaBand } from "@/components/marketing/cta-band";
import { Areas } from "@/components/marketing/home/sections-b";
import { PageHero } from "@/components/marketing/page-hero";
import { HOME_DEFAULTS } from "@/lib/content/home";
import { pageMetadata } from "@/lib/seo";
import { listCities } from "@/server/services/content/community";
import { getHomeContent } from "@/server/services/content/site";

export const revalidate = 3600;

export const metadata: Metadata = pageMetadata({
  title: "Service Areas: Sudbury, Valley East, Lively, Chelmsford, Garson & Area",
  description:
    "Local cleaning teams across Sudbury and surrounding communities. Find your city or check your postal code.",
  path: "/service-areas",
});

export default async function ServiceAreasHub() {
  const [cities, { content }] = await Promise.all([listCities(), getHomeContent()]);
  return (
    <>
      <PageHero
        crumbs={[{ name: "Service areas", path: "/service-areas" }]}
        eyebrow="Service areas"
        title="Local teams across Greater Sudbury."
        intro="Cleaners are assigned by area so they spend their time in your home, not in traffic."
      />
      <div className="-mt-[104px] max-md:-mt-16">
        <Areas
          content={{ ...(content.areas ?? HOME_DEFAULTS.areas), title: "Choose your city" }}
          cities={cities}
        />
      </div>
      <CtaBand
        title="Not sure if we cover you?"
        text="Enter your postal code when you book — we'll tell you right away."
      />
    </>
  );
}
