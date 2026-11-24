import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";
import { CtaBand } from "@/components/marketing/cta-band";
import { TeamSection } from "@/components/marketing/team-section";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("about", "/about", {
    title: "About Veraset Cleaning Services",
    description: "Vetted local cleaning teams across Sudbury and surrounding communities.",
  });

export default function AboutPage() {
  return (
    <CmsPageView
      slug="about"
      path="/about"
      name="About"
      eyebrow="About us"
      fallbackTitle="About us"
    >
      <TeamSection />
      <CtaBand
        title="Ready for a cleaner week?"
        text="Instant price for homes. A same-day quote for businesses."
      />
    </CmsPageView>
  );
}
