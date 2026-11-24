import Link from "next/link";

import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";
import { CtaBand } from "@/components/marketing/cta-band";
import { Plans, type PlanCard } from "@/components/marketing/home/sections-b";
import { Section, SectionHeading } from "@/components/marketing/section";
import { formatPercent } from "@/server/services/content/pricing-display";
import { getPlanDiscounts, listServices } from "@/server/services/content/catalog";
import { getHomeContent, getSiteSettings } from "@/server/services/content/site";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("pricing", "/pricing", {
    title: "Cleaning Prices in Sudbury & Area",
    description: "How cleaning prices work, plus recurring discounts.",
  });

export default async function PricingPage() {
  const [services, discounts, settings, { content }] = await Promise.all([
    listServices(),
    getPlanDiscounts(),
    getSiteSettings(),
    getHomeContent(),
  ]);
  const ph = settings.placeholders.price;
  const save = (f: string) => (discounts[f] ? `Save ${formatPercent(discounts[f]!)}` : "—");
  const plans: PlanCard[] = [
    { label: "One-time", headline: "Full price", note: "Deep clean, move-in/out" },
    {
      label: "Bi-weekly",
      headline: save("BIWEEKLY"),
      note: "Every other week, same team",
      popular: true,
    },
    { label: "Weekly", headline: save("WEEKLY"), note: "Best for busy households" },
    { label: "Monthly", headline: save("MONTHLY"), note: "A reset once a month" },
  ];
  return (
    <CmsPageView
      slug="pricing"
      path="/pricing"
      name="Pricing"
      eyebrow="Pricing"
      fallbackTitle="Pricing"
    >
      <Section tone="surface" labelledBy="starting-title">
        <SectionHeading
          id="starting-title"
          eyebrow="Starting prices"
          title="What a clean starts at"
          intro={
            settings.pricingPublished
              ? "Before tax, for the smallest home. Your exact price appears as you book."
              : `Prices are being finalised and show as ${ph} for now.`
          }
        />
        <div className="overflow-hidden rounded-card border border-line">
          <table className="w-full text-left text-[16px]">
            <caption className="sr-only">Starting prices by service</caption>
            <thead className="bg-admin-ground text-[13px] tracking-[0.04em] text-ink-2 uppercase">
              <tr>
                <th scope="col" className="px-5 py-3 font-semibold">
                  Service
                </th>
                <th scope="col" className="px-5 py-3 font-semibold">
                  Typical time
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Starts at
                </th>
              </tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.slug} className="border-t border-line bg-surface">
                  <th scope="row" className="px-5 py-4 font-semibold">
                    <Link
                      href={`/cleaning-services/${s.slug}`}
                      className="text-ink underline-offset-4 hover:text-green hover:underline"
                    >
                      {s.name}
                    </Link>
                  </th>
                  <td className="px-5 py-4 text-ink-2">
                    {s.hours ? `${s.hours.min}–${s.hours.max} hrs` : "—"}
                  </td>
                  <td className="px-5 py-4 text-right font-semibold text-ink">
                    {s.customQuote
                      ? "Custom quote"
                      : s.startingPriceCents
                        ? `$${Math.round(s.startingPriceCents / 100)}`
                        : ph}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Plans content={content.plans} plans={plans} />
      <CtaBand
        title="See your exact price in a minute."
        text="Your total, including HST, before you book."
        primary={{ label: "Get my price", href: "/book" }}
      />
    </CmsPageView>
  );
}
