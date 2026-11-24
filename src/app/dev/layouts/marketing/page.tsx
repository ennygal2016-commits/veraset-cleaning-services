import { Hero } from "@/components/marketing/home/hero";
import { MarketingLayout } from "@/components/marketing/marketing-layout";
import { HOME_DEFAULTS } from "@/lib/content/home";
import { PLACEHOLDER_DEFAULTS } from "@/lib/content/settings";

/** Layout preview with the real hero and default copy (no database needed). */
export default function MarketingPreview() {
  return (
    <MarketingLayout activePath="/">
      <Hero
        content={HOME_DEFAULTS.hero}
        ratingLabel={`${PLACEHOLDER_DEFAULTS.rating} from ${PLACEHOLDER_DEFAULTS.reviewCount} reviews`}
      />
    </MarketingLayout>
  );
}
