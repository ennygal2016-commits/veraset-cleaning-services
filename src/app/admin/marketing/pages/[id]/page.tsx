import { notFound } from "next/navigation";

import { ContentEditor } from "@/components/admin/marketing/content-editor";
import { env } from "@/env";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Edit page" };
const CORE = new Set([
  "home",
  "pricing",
  "how-it-works",
  "about",
  "reviews",
  "faq",
  "cleaning-resources",
  "careers",
  "contact",
  "privacy",
  "terms",
  "accessibility",
]);
const UUID = /^[0-9a-f-]{36}$/i;

export default async function PageEditor({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("cms.edit", { resource: "/admin/marketing/pages" });
  const { id } = await params;
  if (id !== "new" && !UUID.test(id)) notFound();
  const p = id === "new" ? null : await db.cmsPage.findFirst({ where: { id, deletedAt: null } });
  if (id !== "new" && !p) notFound();
  const core = p ? CORE.has(p.slug) || p.slug.startsWith("fragments/") : false;
  return (
    <ContentEditor
      kind="page"
      appUrl={env.NEXT_PUBLIC_APP_URL}
      slugLocked={core}
      deletable={!core}
      initial={{
        id: p?.id,
        title: p?.title ?? "",
        slug: p?.slug ?? "",
        body: p?.blocks ?? [],
        seoTitle: p?.seoTitle ?? "",
        seoDescription: p?.seoDescription ?? "",
        status: p?.status ?? "DRAFT",
        publishedAt: p?.publishedAt?.toISOString() ?? null,
      }}
    />
  );
}
