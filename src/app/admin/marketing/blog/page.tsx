import Link from "next/link";

import { fmtDate, primaryBtn, TableShell, td } from "@/components/admin/marketing/ui";
import { StatusChip } from "@/components/ui/status-chip";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Blog" };

export default async function BlogList() {
  const user = await requirePermission("cms.view");
  const posts = await db.blogPost.findMany({
    where: { deletedAt: null },
    orderBy: [{ publishedAt: "desc" }, { updatedAt: "desc" }],
    select: { id: true, title: true, slug: true, category: true, status: true, publishedAt: true },
  });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ink-2">Cleaning resources and tips (/cleaning-resources).</p>
        {can(user, "cms.edit") && (
          <Link href="/admin/marketing/blog/new" className={primaryBtn}>
            New post
          </Link>
        )}
      </div>
      <TableShell
        caption="Blog posts"
        head={["Post", "Category", "Status", "Publish date"]}
        empty={posts.length ? null : "No posts yet."}
      >
        {posts.map((p) => (
          <tr key={p.id} className="border-b border-line last:border-0">
            <td className={td}>
              <Link
                href={`/admin/marketing/blog/${p.id}`}
                className="font-semibold text-ink underline"
              >
                {p.title}
              </Link>
              <span className="block text-xs text-ink-muted">/cleaning-resources/{p.slug}</span>
            </td>
            <td className={`${td} text-ink-2`}>{p.category ?? "—"}</td>
            <td className={td}>
              <StatusChip kind="content" status={p.status.toLowerCase() as "draft"} />
            </td>
            <td className={`${td} text-ink-2`}>{fmtDate(p.publishedAt)}</td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}
