import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("privacy", "/privacy", {
    title: "Privacy policy",
    description: "How we collect, use and protect personal information under PIPEDA.",
  });

export default function PrivacyPage() {
  return (
    <CmsPageView
      slug="privacy"
      path="/privacy"
      name="Privacy policy"
      eyebrow="Legal"
      fallbackTitle="Privacy policy"
    />
  );
}
