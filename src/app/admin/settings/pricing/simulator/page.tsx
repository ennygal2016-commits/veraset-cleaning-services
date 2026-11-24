import { PriceSimulator } from "@/components/admin/settings/price-simulator";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Price simulator" };

export default async function SimulatorPage() {
  await requirePermission("settings.view", { resource: "/admin/settings/pricing/simulator" });
  const services = await db.service.findMany({
    where: { active: true, bookableOnline: true, category: "RESIDENTIAL", deletedAt: null },
    select: {
      slug: true,
      name: true,
      addOns: {
        where: { active: true, deletedAt: null },
        select: { slug: true, name: true },
        orderBy: { sortOrder: "asc" },
      },
    },
    orderBy: { sortOrder: "asc" },
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(
    new Date(Date.now() + 7 * 86_400_000),
  );
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Price simulator"
        description="The same calculation online booking uses, with the rules in force on the service date you pick."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Pricing", href: "/admin/settings/pricing" },
          { label: "Simulator" },
        ]}
      />
      <PriceSimulator services={services} today={today} />
    </div>
  );
}
