import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";
import { CtaBand } from "@/components/marketing/cta-band";
import { FaqList } from "@/components/marketing/faq-list";
import { JsonLd } from "@/components/marketing/json-ld";
import { Section } from "@/components/marketing/section";
import { faqJsonLd } from "@/lib/seo";
import { listFaqs } from "@/server/services/content/community";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("faq", "/faq", {
    title: "Cleaning FAQs",
    description: "Answers about booking, pricing, cancellations and our cleaners.",
  });

export default async function FaqPage() {
  const faqs = await listFaqs({});
  const groups = new Map<string, typeof faqs>();
  for (const f of faqs) groups.set(f.category, [...(groups.get(f.category) ?? []), f]);
  return (
    <CmsPageView
      slug="faq"
      path="/faq"
      name="FAQs"
      eyebrow="FAQs"
      fallbackTitle="Frequently asked questions"
    >
      <JsonLd data={faqJsonLd(faqs)} />
      <Section tone="surface" className="!pt-14">
        <nav aria-label="FAQ topics" className="mb-10 flex flex-wrap gap-2">
          {[...groups.keys()].map((g) => (
            <a
              key={g}
              href={`#${g.toLowerCase().replace(/\W+/g, "-")}`}
              className="inline-flex min-h-11 items-center rounded-pill border border-line-strong px-4 text-[15px] font-medium text-ink hover:border-green"
            >
              {g}
            </a>
          ))}
        </nav>
        <div className="flex flex-col gap-14">
          {[...groups.entries()].map(([g, items]) => (
            <section
              key={g}
              aria-labelledby={`faq-${g.toLowerCase().replace(/\W+/g, "-")}`}
              id={g.toLowerCase().replace(/\W+/g, "-")}
              className="scroll-mt-28"
            >
              <h2
                id={`faq-${g.toLowerCase().replace(/\W+/g, "-")}`}
                className="mb-4 font-display text-[28px] font-bold text-ink"
              >
                {g}
              </h2>
              <FaqList faqs={items} firstOpen={false} />
            </section>
          ))}
        </div>
      </Section>
      <CtaBand
        title="Still have a question?"
        text="Call us, or send a message and we'll reply within one business day."
        primary={{ label: "Contact us", href: "/contact" }}
      />
    </CmsPageView>
  );
}
