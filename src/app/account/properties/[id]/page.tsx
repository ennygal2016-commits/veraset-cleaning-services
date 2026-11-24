import { notFound } from "next/navigation";
import { Users } from "lucide-react";

import { CleanerPrefs } from "@/components/portal/cleaner-prefs";
import { PortalCard } from "@/components/portal/portal-ui";
import { PropertyForm } from "@/components/portal/property-form";
import { PageHeader } from "@/components/ui/page-header";
import { cleanerPreferences, getProperty, ROOMS } from "@/server/services/portal/properties";
import { requirePortal } from "@/server/services/portal/scope";

export const metadata = { title: "Property" };

/** "kitchen" (entered by the office) shows up in the form's "Kitchen" field. */
function normaliseRooms(prefs: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(prefs).map(([k, v]) => [
      ROOMS.find((r) => r.toLowerCase() === k.toLowerCase()) ?? k,
      v,
    ]),
  );
}

/** "new" renders an empty form; otherwise the scoped property (another client's id → 404). */
export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const scope = await requirePortal();
  const { id } = await params;
  const isNew = id === "new";
  const p = isNew ? null : await getProperty(scope, id);
  if (!isNew && !p) notFound();
  if (isNew && scope.restricted) notFound();
  const people = p ? await cleanerPreferences(scope, p.id) : [];
  const initial = p
    ? {
        label: p.label ?? "",
        line1: p.line1,
        line2: p.line2 ?? "",
        city: p.city,
        postalCode: p.postalCode,
        type: p.type,
        sizeBand: p.sizeBand,
        bedrooms: p.bedrooms,
        bathrooms: p.bathrooms,
        hasPets: p.hasPets,
        petNotes: p.petNotes ?? "",
        parkingNotes: p.parkingNotes ?? "",
        entryMethod: p.entryMethod,
        roomPreferences: normaliseRooms((p.roomPreferences ?? {}) as Record<string, string>),
        hasAccessCode: p.hasAccessCode,
        hasAlarmCode: p.hasAlarmCode,
        hasAccessNotes: p.hasAccessNotes,
      }
    : {
        label: "",
        line1: "",
        line2: "",
        city: "Sudbury",
        postalCode: "",
        type: "HOUSE" as const,
        sizeBand: null,
        bedrooms: 2,
        bathrooms: 1,
        hasPets: false,
        petNotes: "",
        parkingNotes: "",
        entryMethod: "HOME" as const,
        roomPreferences: {},
        hasAccessCode: false,
        hasAlarmCode: false,
        hasAccessNotes: false,
      };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[
          { label: "Properties", href: "/account/properties" },
          { label: isNew ? "New" : (p!.label ?? p!.line1) },
        ]}
        title={isNew ? "Add a property" : (p!.label ?? p!.line1)}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <PortalCard title="Details">
          <PropertyForm
            propertyId={p?.id ?? null}
            initial={initial as never}
            restricted={scope.restricted}
          />
        </PortalCard>
        {p && (
          <PortalCard title="Your cleaners" icon={Users}>
            <CleanerPrefs propertyId={p.id} people={people} />
          </PortalCard>
        )}
      </div>
    </div>
  );
}
