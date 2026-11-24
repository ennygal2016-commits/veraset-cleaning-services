import Link from "next/link";

import { fmtDate, primaryBtn, TableShell, td } from "@/components/admin/marketing/ui";
import { StatusChip } from "@/components/ui/status-chip";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { pagePath } from "@/server/services/marketing/cms";

export const metadata = { title: "Website pages" };

export default async function PagesList() {
  const user = await requirePermission("cms.view");
  const pages = await db.cmsPage.findMany({
    where: { deletedAt: null },
    orderBy: { slug: "asc" },
    select: { id: true, title: true, slug: true, status: true, updatedAt: true },
  });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ink-2">
          Core pages (home, pricing, about…) and pages you add. Fragments are snippets shown inside
          other pages.
        </p>
        {can(user, "cms.edit") && (
          <Link href="/admin/marketing/pages/new" className={primaryBtn}>
            New page
          </Link>
        )}
      </div>
      <TableShell
        caption="Website pages"
        head={["Page", "Address", "Status", "Updated"]}
        empty={pages.length ? null : "No pages yet."}
      >
        {pages.map((p) => (
          <tr key={p.id} className="border-b border-line last:border-0">
            <td className={td}>
              <Link
                href={`/admin/marketing/pages/${p.id}`}
                className="font-semibold text-ink underline"
              >
                {p.title}
              </Link>
            </td>
            <td className={`${td} text-ink-2`}>{pagePath(p.slug) ?? `(fragment) ${p.slug}`}</td>
            <td className={td}>
              <StatusChip kind="content" status={p.status.toLowerCase() as "draft"} />
            </td>
            <td className={`${td} text-ink-2`}>{fmtDate(p.updatedAt)}</td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}
