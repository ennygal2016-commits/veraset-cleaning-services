import Link from "next/link";

import { fmtDate, TableShell, td } from "@/components/admin/marketing/ui";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Service pages" };

export default async function ServicesList() {
  await requirePermission("cms.view");
  const services = await db.service.findMany({
    where: { deletedAt: null },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      name: true,
      slug: true,
      active: true,
      seoTitle: true,
      seoDescription: true,
      updatedAt: true,
    },
  });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-2">
        Marketing copy and SEO for each service page. Saving updates the live page immediately.
      </p>
      <TableShell
        caption="Service pages"
        head={["Service", "Address", "SEO", "Updated"]}
        empty={services.length ? null : "No services."}
      >
        {services.map((s) => (
          <tr key={s.id} className="border-b border-line last:border-0">
            <td className={td}>
              <Link
                href={`/admin/marketing/services/${s.id}`}
                className="font-semibold text-ink underline"
              >
                {s.name}
              </Link>
              {!s.active && <span className="block text-xs text-ink-muted">Inactive</span>}
            </td>
            <td className={`${td} text-ink-2`}>/cleaning-services/{s.slug}</td>
            <td className={`${td} text-ink-2`}>
              {s.seoTitle && s.seoDescription ? "Complete" : "Missing fields"}
            </td>
            <td className={`${td} text-ink-2`}>{fmtDate(s.updatedAt)}</td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}
