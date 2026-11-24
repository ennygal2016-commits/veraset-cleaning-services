import { notFound } from "next/navigation";

import { ContentEditor } from "@/components/admin/marketing/content-editor";
import { env } from "@/env";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Edit city page" };
const UUID = /^[0-9a-f-]{36}$/i;

export default async function CityEditor({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("cms.edit", { resource: "/admin/marketing/cities" });
  const { id } = await params;
  if (id !== "new" && !UUID.test(id)) notFound();
  const c = id === "new" ? null : await db.city.findFirst({ where: { id, deletedAt: null } });
  if (id !== "new" && !c) notFound();
  return (
    <ContentEditor
      kind="city"
      appUrl={env.NEXT_PUBLIC_APP_URL}
      initial={{
        id: c?.id,
        title: c?.name ?? "",
        slug: c?.slug ?? "",
        body: c?.body ?? [],
        seoTitle: c?.seoTitle ?? "",
        seoDescription: c?.seoDescription ?? "",
        status: c?.pageStatus ?? "DRAFT",
        publishedAt: c?.publishedAt?.toISOString() ?? null,
        headline: c?.headline ?? "",
        intro: c?.intro ?? "",
        neighbourhoods: (c?.neighbourhoods ?? []).join(", "),
        active: c?.active ?? true,
      }}
    />
  );
}
