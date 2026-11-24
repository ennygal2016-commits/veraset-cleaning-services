import { notFound } from "next/navigation";

import { ContentEditor } from "@/components/admin/marketing/content-editor";
import { env } from "@/env";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Edit post" };
const UUID = /^[0-9a-f-]{36}$/i;

export default async function PostEditor({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("cms.edit", { resource: "/admin/marketing/blog" });
  const { id } = await params;
  if (id !== "new" && !UUID.test(id)) notFound();
  const p = id === "new" ? null : await db.blogPost.findFirst({ where: { id, deletedAt: null } });
  if (id !== "new" && !p) notFound();
  return (
    <ContentEditor
      kind="post"
      appUrl={env.NEXT_PUBLIC_APP_URL}
      initial={{
        id: p?.id,
        title: p?.title ?? "",
        slug: p?.slug ?? "",
        body: p?.body ?? [],
        seoTitle: p?.seoTitle ?? "",
        seoDescription: p?.seoDescription ?? "",
        status: p?.status ?? "DRAFT",
        publishedAt: p?.publishedAt?.toISOString() ?? null,
        excerpt: p?.excerpt ?? "",
        category: p?.category ?? "",
        tags: (p?.tags ?? []).join(", "),
        authorName: p?.authorName ?? "",
        coverImageId: p?.coverImageKey && UUID.test(p.coverImageKey) ? p.coverImageKey : "",
        coverImageAlt: p?.coverImageAlt ?? "",
      }}
    />
  );
}
