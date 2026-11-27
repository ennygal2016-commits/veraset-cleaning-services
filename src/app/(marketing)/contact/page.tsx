import { Suspense } from "react";
import { Clock, Mail, Phone } from "lucide-react";

import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";
import { QuoteForm } from "@/components/marketing/forms/quote-form";
import { site } from "@/lib/site";
import { listServices } from "@/server/services/content/catalog";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("contact", "/contact", {
    title: "Get a Cleaning Quote",
    description: "Request a quote for home or office cleaning. We reply within one business day.",
  });

export default async function ContactPage() {
  const services = (await listServices()).map((s) => ({
    slug: s.slug,
    name: s.name,
    category: s.category,
  }));
  return (
    <CmsPageView
      slug="contact"
      path="/contact"
      name="Get a quote"
      eyebrow="Contact"
      fallbackTitle="Get a quote"
    >
      <div className="container-marketing grid gap-10 pb-[104px] lg:grid-cols-[1.6fr_1fr]">
        <div className="rounded-card border border-line bg-surface p-6 sm:p-10">
          {/* useSearchParams (?service=, ?type=business) keeps the page static; the form hydrates with the params. */}
          <Suspense>
            <QuoteForm services={services} phone={site.phone} />
          </Suspense>
        </div>
        <aside
          aria-label="Other ways to reach us"
          className="flex flex-col gap-4 self-start rounded-card bg-ink p-8 text-on-ink"
        >
          <h2 className="font-display text-2xl font-bold">Prefer to talk?</h2>
          <a
            href={site.phone.href}
            className="flex min-h-11 items-center gap-3 text-lg font-semibold hover:text-sun"
          >
            <Phone aria-hidden className="size-5 text-sun" /> {site.phone.display}
          </a>
          <a
            href={`mailto:${site.email}`}
            className="flex min-h-11 items-center gap-3 text-on-ink-muted hover:text-sun"
          >
            <Mail aria-hidden className="size-5 shrink-0 text-sun" />
            <span className="min-w-0 break-all">{site.email}</span>
          </a>
          <p className="flex items-center gap-3 text-on-ink-muted">
            <Clock aria-hidden className="size-5 text-sun" /> {site.hours}
          </p>
        </aside>
      </div>
    </CmsPageView>
  );
}
