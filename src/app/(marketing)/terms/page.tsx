import { CmsPageView, cmsMetadata } from "@/components/marketing/cms-page";

export const revalidate = 3600;

export const generateMetadata = () =>
  cmsMetadata("terms", "/terms", {
    title: "Terms of service",
    description: "Terms for booking cleaning services with Brightnest.",
  });

export default function TermsPage() {
  return (
    <CmsPageView
      slug="terms"
      path="/terms"
      name="Terms of service"
      eyebrow="Legal"
      fallbackTitle="Terms of service"
    />
  );
}
