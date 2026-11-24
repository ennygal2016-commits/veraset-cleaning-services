import { notFound } from "next/navigation";

import { ZoneEditor } from "@/components/admin/settings/zone-editor";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getZone } from "@/server/services/settings/zones";

export const metadata = { title: "Service zone" };

export default async function ZonePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePermission("settings.view", {
    resource: `/admin/settings/zones/${id}`,
  });
  const isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [zone, cities] = await Promise.all([
    isNew ? null : getZone(id),
    db.city.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  if (!isNew && !zone) notFound();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={zone?.name ?? "New zone"}
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Zones", href: "/admin/settings/zones" },
          { label: zone?.name ?? "New" },
        ]}
      />
      <ZoneEditor
        canEdit={can(user, "settings.manage")}
        cities={cities}
        zone={
          zone
            ? {
                id: zone.id,
                name: zone.name,
                code: zone.code,
                cityId: zone.cityId,
                prefixes: zone.fsaPrefixes,
                polygon: zone.polygon,
                capacityPerSlot: zone.capacityPerSlot,
                surchargeCents: zone.surchargeCents,
                color: zone.color,
              }
            : {
                id: null,
                name: "",
                code: "",
                cityId: "",
                prefixes: [],
                polygon: null,
                capacityPerSlot: 4,
                surchargeCents: 0,
                color: null,
              }
        }
      />
    </div>
  );
}
