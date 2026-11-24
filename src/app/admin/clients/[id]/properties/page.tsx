import { notFound } from "next/navigation";

import { PROPERTY_TYPE_LABEL } from "@/lib/client-labels";
import { Card } from "@/components/admin/clients/card";
import { ContactDialog, RemoveContact } from "@/components/admin/clients/contact-form";
import { portalLabel } from "@/components/admin/clients/overview-cards";
import { PropertyDialog } from "@/components/admin/clients/property-form";
import { RevealAccess } from "@/components/admin/clients/reveal-access";
import { PropertyChecklist } from "@/components/admin/quality/property-checklist";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getClientHeader, getOverview } from "@/server/services/clients/profile";

export const metadata = { title: "Client properties" };

export default async function ClientProperties({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("clients.view", { resource: "/admin/clients" });
  const { id } = await params;
  const [c, o] = await Promise.all([getClientHeader(id), getOverview(id)]);
  if (!c) notFound();
  // Shared templates plus this client's own property copies (other clients' copies stay hidden).
  const templates = await db.checklistTemplate.findMany({
    where: {
      active: true,
      deletedAt: null,
      OR: [{ propertyId: null }, { propertyId: { in: o.properties.map((p) => p.id) } }],
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const quality = can(user, "quality.edit");
  const edit = can(user, "clients.edit") && !c.anonymisedAt;
  const commercial = c.type !== "RESIDENTIAL";
  const contacts = c.contacts.map((x) => ({
    id: x.id,
    name: [x.firstName, x.lastName].filter(Boolean).join(" "),
  }));
  const locations = o.properties.map((p) => ({ id: p.id, label: p.label ?? p.line1 }));

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Card
        title={commercial ? "Locations" : "Properties"}
        action={
          edit ? (
            <PropertyDialog
              clientId={id}
              templates={templates}
              contacts={contacts}
              commercial={commercial}
            />
          ) : undefined
        }
      >
        <ul className="flex flex-col gap-4">
          {o.properties.map((p) => (
            <li
              key={p.id}
              className="flex flex-col gap-3 rounded-xl border border-line p-4"
              data-property={p.id}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-ink">
                    {p.label ? `${p.label} · ` : ""}
                    {p.line1}
                    {p.line2 ? `, ${p.line2}` : ""}
                  </p>
                  <p className="text-sm text-ink-2">
                    {p.city} {p.postalCode} · {PROPERTY_TYPE_LABEL[p.type]} · {p.bedrooms} bed ·{" "}
                    {p.bathrooms} bath{p.zone ? ` · ${p.zone.name}` : " · outside service zones"}
                  </p>
                  <p className="text-sm text-ink-muted">
                    Checklist: {p.checklistTemplate?.name ?? "service default"}
                    {commercial
                      ? ` · Billing: ${p.billingContact ? [p.billingContact.firstName, p.billingContact.lastName].filter(Boolean).join(" ") : "client billing contact"}`
                      : ""}
                  </p>
                </div>
                {edit && (
                  <PropertyDialog
                    clientId={id}
                    propertyId={p.id}
                    templates={templates}
                    contacts={contacts}
                    commercial={commercial}
                    initial={{
                      label: p.label ?? "",
                      line1: p.line1,
                      line2: p.line2 ?? "",
                      city: p.city,
                      postalCode: p.postalCode,
                      type: p.type,
                      sqft: p.sqft ? String(p.sqft) : "",
                      bedrooms: String(p.bedrooms),
                      bathrooms: String(p.bathrooms),
                      hasPets: p.hasPets,
                      petNotes: p.petNotes ?? "",
                      parkingNotes: p.parkingNotes ?? "",
                      hazards: p.hazards ?? "",
                      entryMethod: p.entryMethod,
                      checklistTemplateId: p.checklistTemplateId ?? "",
                      billingContactId: p.billingContactId ?? "",
                      has: {
                        accessCode: Boolean(p.accessCodeEnc),
                        alarmCode: Boolean(p.alarmCodeEnc),
                        accessNotes: Boolean(p.accessNotesEnc),
                      },
                    }}
                  />
                )}
              </div>
              {quality && (
                <PropertyChecklist
                  propertyId={p.id}
                  templateId={p.checklistTemplateId}
                  own={p.checklistTemplate?.propertyId === p.id}
                />
              )}
              <RevealAccess
                propertyId={p.id}
                canReveal={can(user, "property.access.reveal")}
                has={{
                  accessCode: Boolean(p.accessCodeEnc),
                  alarmCode: Boolean(p.alarmCodeEnc),
                  accessNotes: Boolean(p.accessNotesEnc),
                }}
              />
              {(p.hasPets || p.hazards || p.parkingNotes) && (
                <p className="text-sm text-ink-2">
                  {[
                    p.hasPets && `Pets: ${p.petNotes ?? "yes"}`,
                    p.hazards && `Hazards: ${p.hazards}`,
                    p.parkingNotes && `Parking: ${p.parkingNotes}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </li>
          ))}
          {!o.properties.length && <li className="text-ink-2">No properties yet.</li>}
        </ul>
      </Card>

      <div id="contacts">
        <Card
          title="Contacts"
          action={edit ? <ContactDialog clientId={id} locations={locations} /> : undefined}
        >
          <ul className="flex flex-col divide-y divide-line">
            {c.contacts.map((x) => {
              const name = [x.firstName, x.lastName].filter(Boolean).join(" ");
              const portal =
                !x.user || x.user.status !== "ACTIVE"
                  ? "none"
                  : x.user.roles.some((r) => r.role.key === "CLIENT")
                    ? "full"
                    : "location";
              return (
                <li
                  key={x.id}
                  className="flex items-start justify-between gap-2 py-3"
                  data-contact={x.id}
                >
                  <div className="min-w-0 text-[15px]">
                    <p className="font-semibold text-ink">
                      {name}
                      {x.title ? (
                        <span className="font-normal text-ink-muted"> · {x.title}</span>
                      ) : null}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {[x.isPrimary && "Primary", x.isBilling && "Billing", portalLabel(x)]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <p className="truncate text-ink-2">
                      {[x.email, x.phone].filter(Boolean).join(" · ") || "No contact details"}
                    </p>
                    {commercial && x.properties.length > 0 && (
                      <p className="text-xs text-ink-muted">
                        Locations:{" "}
                        {x.properties
                          .map((pp) => locations.find((l) => l.id === pp.id)?.label)
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                    )}
                  </div>
                  {edit && (
                    <div className="flex shrink-0">
                      <ContactDialog
                        clientId={id}
                        contactId={x.id}
                        locations={locations}
                        initial={{
                          firstName: x.firstName,
                          lastName: x.lastName ?? "",
                          title: x.title ?? "",
                          email: x.email ?? "",
                          phone: x.phone ?? "",
                          isPrimary: x.isPrimary,
                          isBilling: x.isBilling,
                          portal,
                          propertyIds: x.properties.map((pp) => pp.id),
                        }}
                      />
                      {!x.isPrimary && <RemoveContact clientId={id} contactId={x.id} name={name} />}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </div>
  );
}
