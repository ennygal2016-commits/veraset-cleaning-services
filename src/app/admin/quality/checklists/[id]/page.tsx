import Link from "next/link";
import { notFound } from "next/navigation";

import { ChecklistEditor, type EditorTemplate } from "@/components/admin/quality/checklist-editor";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getTemplate } from "@/server/services/quality/checklists";

export const metadata = { title: "Edit checklist" };

/** "new" or a template id. View-only users see the tasks without the editor. */
export default async function ChecklistPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("quality.view", { resource: "/admin/quality/checklists" });
  const { id } = await params;
  const [t, services] = await Promise.all([
    id === "new" ? null : getTemplate(id),
    db.service.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  if (id !== "new" && !t) notFound();
  const template: EditorTemplate = t
    ? {
        id: t.id,
        name: t.name,
        description: t.description ?? "",
        serviceId: t.serviceId ?? "",
        active: t.active,
        isDefault: t.defaultFor.length > 0,
        propertyLabel: t.property
          ? `${t.property.client.displayName} · ${t.property.line1}, ${t.property.city}`
          : null,
        items: t.items.map((i) => ({
          id: i.id,
          room: i.room,
          label: i.label,
          requiresPhoto: i.requiresPhoto,
          isAddOn: i.isAddOn,
        })),
      }
    : {
        name: "",
        description: "",
        serviceId: "",
        active: true,
        isDefault: false,
        propertyLabel: null,
        items: [],
      };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-bold text-ink">{t ? t.name : "New checklist"}</h2>
        {t?.property ? (
          <Link
            href={`/admin/clients/${t.property.clientId}/properties`}
            className="text-sm font-semibold text-green underline"
          >
            Back to the property
          </Link>
        ) : (
          <Link
            href="/admin/quality/checklists"
            className="text-sm font-semibold text-green underline"
          >
            All checklists
          </Link>
        )}
      </div>
      {can(user, "quality.edit") ? (
        <ChecklistEditor template={template} services={services} />
      ) : (
        <ol className="flex flex-col gap-1 rounded-card-admin border border-line bg-surface p-4 text-[15px]">
          {template.items.map((i) => (
            <li key={i.id}>
              <span className="font-semibold">{i.room}:</span> {i.label}
              {i.requiresPhoto ? " (photo)" : ""}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
