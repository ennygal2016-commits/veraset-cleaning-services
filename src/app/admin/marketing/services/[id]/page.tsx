import { notFound } from "next/navigation";

import { ServicePageForm } from "@/components/admin/marketing/service-page-form";
import { env } from "@/env";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Edit service page" };

export default async function ServiceEditor({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("cms.edit", { resource: "/admin/marketing/services" });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await db.service.findFirst({ where: { id, deletedAt: null } });
  if (!s) notFound();
  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-display text-2xl font-bold text-ink">{s.name}</h2>
      <ServicePageForm
        appUrl={env.NEXT_PUBLIC_APP_URL}
        initial={{
          id: s.id,
          name: s.name,
          slug: s.slug,
          eyebrow: s.eyebrow ?? "",
          heroTitle: s.heroTitle ?? "",
          heroIntro: s.heroIntro ?? "",
          cardDescription: s.cardDescription ?? "",
          description: s.description ?? "",
          ctaTitle: s.ctaTitle ?? "",
          ctaText: s.ctaText ?? "",
          seoTitle: s.seoTitle ?? "",
          seoDescription: s.seoDescription ?? "",
          typicalHoursMin: s.typicalHoursMin,
          typicalHoursMax: s.typicalHoursMax,
        }}
      />
    </div>
  );
}
