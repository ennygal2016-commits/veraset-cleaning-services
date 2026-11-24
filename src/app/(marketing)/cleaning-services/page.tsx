import type { Metadata } from "next";

import { CtaBand } from "@/components/marketing/cta-band";
import { ServicesGrid } from "@/components/marketing/home/sections-a";
import { PageHero } from "@/components/marketing/page-hero";
import { pageMetadata } from "@/lib/seo";
import { listServices } from "@/server/services/content/catalog";
import { getSiteSettings } from "@/server/services/content/site";

export const revalidate = 3600;

export const metadata: Metadata = pageMetadata({
  title: "Cleaning Services in Sudbury & Area",
  description:
    "Regular, deep, move-in/out, Airbnb, post-construction, office and commercial cleaning across Sudbury and surrounding communities.",
  path: "/cleaning-services",
});

export default async function ServicesHub() {
  const [services, settings] = await Promise.all([listServices(), getSiteSettings()]);
  const residential = services.filter((s) => s.category === "RESIDENTIAL");
  const commercial = services.filter((s) => s.category === "COMMERCIAL");
  return (
    <>
      <PageHero
        crumbs={[{ name: "Services", path: "/cleaning-services" }]}
        eyebrow="Services"
        title="Cleaning for homes and businesses."
        intro="Pick a service to see what's included room by room, typical time on site and how pricing works."
      />
      <ServicesGrid
        content={{ eyebrow: "For homes", title: "Residential cleaning" }}
        headingId="residential-title"
        services={residential}
        pricePlaceholder={settings.placeholders.price}
        limit={12}
        hideAction
      />
      <div className="-mt-[104px] max-md:-mt-16">
        <ServicesGrid
          content={{ eyebrow: "For businesses", title: "Commercial cleaning" }}
          headingId="commercial-title"
          services={commercial}
          pricePlaceholder={settings.placeholders.price}
          limit={12}
          hideAction
          startIndex={residential.length}
        />
      </div>
      <CtaBand
        title="Not sure which service you need?"
        text="Tell us about your space and we'll recommend one."
        primary={{ label: "Get a quote", href: "/contact" }}
      />
    </>
  );
}
