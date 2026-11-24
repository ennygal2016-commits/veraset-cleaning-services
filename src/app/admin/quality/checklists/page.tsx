import Link from "next/link";
import { Camera, Plus } from "lucide-react";

import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listTemplates } from "@/server/services/quality/checklists";

export const metadata = { title: "Checklists" };

export default async function ChecklistsPage() {
  const user = await requirePermission("quality.view", { resource: "/admin/quality/checklists" });
  const templates = await listTemplates();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ink-2">
          Templates per service, grouped by room. Properties can have their own copy (from the
          client&apos;s Properties tab).
        </p>
        {can(user, "quality.edit") && (
          <Link
            href="/admin/quality/checklists/new"
            className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-green px-4 text-[15px] font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
          >
            <Plus aria-hidden className="size-4" /> New checklist
          </Link>
        )}
      </div>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {templates.map((t) => {
          const rooms = new Set(t.items.map((i) => i.room)).size;
          const photos = t.items.filter((i) => i.requiresPhoto).length;
          return (
            <li key={t.id}>
              <Link
                href={`/admin/quality/checklists/${t.id}`}
                className="flex h-full flex-col gap-2 rounded-card-admin border border-line bg-surface p-4 hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-display text-lg font-bold text-ink">{t.name}</span>
                  {!t.active && (
                    <span className="rounded-pill bg-neutral-tint px-2 py-0.5 text-xs font-semibold text-ink-2">
                      Inactive
                    </span>
                  )}
                </span>
                <span className="text-sm text-ink-2">
                  {t.service?.name ?? "Any service"}
                  {t.defaultFor.length
                    ? ` · default for ${t.defaultFor.map((s) => s.name).join(", ")}`
                    : ""}
                </span>
                <span className="mt-auto flex flex-wrap gap-3 text-sm text-ink-2">
                  <span>
                    {rooms} room{rooms === 1 ? "" : "s"}
                  </span>
                  <span>{t._count.items} tasks</span>
                  <span className="inline-flex items-center gap-1">
                    <Camera aria-hidden className="size-4" /> {photos} photo-required
                  </span>
                  {t._count.properties ? (
                    <span>
                      {t._count.properties} propert{t._count.properties === 1 ? "y" : "ies"}
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
