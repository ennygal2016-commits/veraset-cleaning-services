/** Static data the booking wizard needs on load (services, add-ons, plan discounts, policy). */
import "server-only";

import { db } from "@/server/db";

import { cached, TAGS } from "./cache";
import { getPlanDiscounts } from "./catalog";
import { getSiteSettings } from "./site";

export type BookingCatalog = {
  services: {
    slug: string;
    name: string;
    short: string;
    addOns: { slug: string; name: string; priceCents: number }[];
  }[];
  /** Frequency → discount in basis points (from the FREQUENCY_DISCOUNT rules). */
  discounts: Record<string, number>;
  pricingPublished: boolean;
  cancellationHours: number;
};

export const getBookingCatalog = cached(
  async (): Promise<BookingCatalog> => {
    const [services, discounts, site, policy] = await Promise.all([
      db.service.findMany({
        where: { active: true, bookableOnline: true, category: "RESIDENTIAL", deletedAt: null },
        orderBy: { sortOrder: "asc" },
        include: {
          addOns: { where: { active: true, deletedAt: null }, orderBy: { sortOrder: "asc" } },
        },
      }),
      getPlanDiscounts(),
      getSiteSettings(),
      db.setting.findUnique({ where: { key: "policy.cancellation" } }),
    ]);
    const hours = (policy?.value as { windowHours?: unknown } | null)?.windowHours;
    return {
      services: services.map((s) => ({
        slug: s.slug,
        name: s.name,
        short: s.shortDescription ?? "",
        addOns: s.addOns.map((a) => ({ slug: a.slug, name: a.name, priceCents: a.priceCents })),
      })),
      discounts,
      pricingPublished: site.pricingPublished,
      cancellationHours: typeof hours === "number" ? hours : 48,
    };
  },
  "booking-catalog",
  [TAGS.services, TAGS.pricing, TAGS.settings],
);
