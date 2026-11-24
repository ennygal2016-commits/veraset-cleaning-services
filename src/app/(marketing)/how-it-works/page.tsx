import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";
import { CtaBand } from "@/components/marketing/cta-band";
import { HowItWorks } from "@/components/marketing/home/sections-a";
import { getHomeContent } from "@/server/services/content/site";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("how-it-works", "/how-it-works", {
    title: "How Booking a Clean Works",
    description: "Tell us about your space, pick a time and relax.",
  });

export default async function HowItWorksPage() {
  const { content } = await getHomeContent();
  return (
    <CmsPageView
      slug="how-it-works"
      path="/how-it-works"
      name="How it works"
      eyebrow="How it works"
      fallbackTitle="How it works"
    >
      <HowItWorks content={content.howItWorks} />
      <div className="pt-[104px] max-md:pt-16">
        <CtaBand
          title="Ready when you are."
          text="Start with your postal code — it takes about a minute."
          primary={{ label: "Get my price", href: "/book" }}
        />
      </div>
    </CmsPageView>
  );
}
