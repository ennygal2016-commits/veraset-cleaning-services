import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("accessibility", "/accessibility", {
    title: "Accessibility",
    description: "Our commitment to AODA and WCAG 2.1 AA.",
  });

export default function AccessibilityPage() {
  return (
    <CmsPageView
      slug="accessibility"
      path="/accessibility"
      name="Accessibility"
      eyebrow="Legal"
      fallbackTitle="Accessibility"
    />
  );
}
