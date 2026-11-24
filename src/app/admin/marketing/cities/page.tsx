import Link from "next/link";

import { fmtDate, primaryBtn, TableShell, td } from "@/components/admin/marketing/ui";
import { StatusChip } from "@/components/ui/status-chip";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "City pages" };

export default async function CitiesList() {
  const user = await requirePermission("cms.view");
  const cities = await db.city.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { zones: true } } },
  });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ink-2">
          Each city has a page at /service-areas/&lt;city&gt;. Bookings still need a service zone
          covering its postal codes (Settings → Zones).
        </p>
        {can(user, "cms.edit") && (
          <Link href="/admin/marketing/cities/new" className={primaryBtn}>
            New city page
          </Link>
        )}
      </div>
      <TableShell
        caption="City pages"
        head={["City", "Page", "Zones", "Updated"]}
        empty={cities.length ? null : "No cities yet."}
      >
        {cities.map((c) => (
          <tr key={c.id} className="border-b border-line last:border-0" data-city={c.slug}>
            <td className={td}>
              <Link
                href={`/admin/marketing/cities/${c.id}`}
                className="font-semibold text-ink underline"
              >
                {c.name}
              </Link>
              <span className="block text-xs text-ink-muted">
                /service-areas/{c.slug}
                {c.active ? "" : " · inactive"}
              </span>
            </td>
            <td className={td}>
              <StatusChip kind="content" status={c.pageStatus.toLowerCase() as "draft"} />
            </td>
            <td className={`${td} text-ink-2 tabular-nums`}>{c._count.zones}</td>
            <td className={`${td} text-ink-2`}>{fmtDate(c.updatedAt)}</td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}
