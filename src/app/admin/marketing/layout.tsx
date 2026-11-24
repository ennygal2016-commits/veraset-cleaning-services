import { MarketingTabs } from "@/components/admin/marketing/marketing-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";

/** Marketing & website: CMS (pages, services, cities, blog, FAQs, team, media, redirects) and growth tools. */
export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("cms.view", { resource: "/admin/marketing" });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Marketing & website"
        description="Edit the public website, moderate reviews, and run promos, referrals, gift cards and email campaigns."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing & website" }]}
      />
      <MarketingTabs />
      {children}
    </div>
  );
}
