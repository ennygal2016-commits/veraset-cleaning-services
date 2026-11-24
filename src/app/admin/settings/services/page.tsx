import Link from "next/link";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { AddOnForm, ServiceEditor } from "@/components/admin/settings/catalog-forms";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { formatAmount } from "@/lib/settings/pricing-rules";
import { deleteAddOnAction } from "@/server/actions/settings";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listCatalog } from "@/server/services/settings/catalog";

export const metadata = { title: "Services & add-ons" };
const card = "flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5";

export default async function ServicesSettingsPage() {
  const user = await requirePermission("settings.view", { resource: "/admin/settings/services" });
  const canEdit = can(user, "settings.manage");
  const { services, addOns, checklists } = await listCatalog();
  const svcOpts = services.map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Services & add-ons"
        description="What clients can book and the extras they can add. Prices per size band live in Pricing; website copy in Marketing → Services."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Services" },
        ]}
      />
      <section aria-labelledby="svc-h" className="flex flex-col gap-3">
        <h2 id="svc-h" className="font-display text-xl font-bold text-ink">
          Services
        </h2>
        {services.map((s) => (
          <details key={s.id} className={card} data-service={s.slug}>
            <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-3 font-semibold text-ink">
              {s.name}
              <span className="text-sm font-normal text-ink-2">
                {s.category === "RESIDENTIAL" ? "Residential" : "Commercial"} · team of{" "}
                {s.defaultTeamSize}
              </span>
              <StatusChip
                kind="setting"
                status={s.active ? (s.bookableOnline ? "ONLINE" : "OFFICE") : "INACTIVE"}
              />
            </summary>
            <Link
              href={`/admin/settings/pricing?service=${s.id}`}
              className="w-fit text-sm font-semibold text-green underline"
            >
              Prices for {s.name}
            </Link>
            <ServiceEditor
              canEdit={canEdit}
              addOns={addOns.map((a) => ({ id: a.id, name: a.name }))}
              checklists={checklists}
              service={{
                id: s.id,
                name: s.name,
                category: s.category,
                active: s.active,
                bookableOnline: s.bookableOnline,
                taxable: s.taxable,
                defaultTeamSize: s.defaultTeamSize,
                requiredSkill: s.requiredSkill,
                checklistTemplateId: s.checklistTemplateId,
                sortOrder: s.sortOrder,
                addOnIds: s.addOns.map((a) => a.id),
              }}
            />
          </details>
        ))}
      </section>
      <section aria-labelledby="ao-h" className="flex flex-col gap-3">
        <h2 id="ao-h" className="font-display text-xl font-bold text-ink">
          Add-ons
        </h2>
        <p className="text-ink-2">
          Price changes apply to new quotes and bookings; booked visits keep the price they were
          quoted.
        </p>
        {addOns.map((a) => (
          <details key={a.id} className={card} data-addon={a.slug}>
            <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-3 font-semibold text-ink">
              {a.name}
              <span className="text-sm font-normal text-ink-2">
                {formatAmount("FIXED_CENTS", a.priceCents)} · +{a.extraMinutes} min
              </span>
              {!a.active && <StatusChip kind="setting" status="INACTIVE" />}
            </summary>
            <AddOnForm
              canEdit={canEdit}
              services={svcOpts}
              addOn={{
                id: a.id,
                name: a.name,
                description: a.description,
                priceCents: a.priceCents,
                extraMinutes: a.extraMinutes,
                taxable: a.taxable,
                active: a.active,
                sortOrder: a.sortOrder,
                serviceIds: a.services.map((s) => s.id),
              }}
            />
            {canEdit && (
              <div>
                <ActionButton
                  label="Delete add-on"
                  tone="danger"
                  srLabel={a.name}
                  confirm={`Delete ${a.name}? Past visits keep it.`}
                  success="Deleted"
                  run={deleteAddOnAction.bind(null, a.id)}
                />
              </div>
            )}
          </details>
        ))}
        {canEdit && (
          <div className={card}>
            <h3 className="font-display text-lg font-bold text-ink">New add-on</h3>
            <AddOnForm canEdit services={svcOpts} addOn={null} />
          </div>
        )}
      </section>
    </div>
  );
}
