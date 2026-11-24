import { FaqBoard } from "@/components/admin/marketing/faq-board";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "FAQs" };

export default async function FaqsPage() {
  const user = await requirePermission("cms.view");
  const [faqs, services] = await Promise.all([
    db.faq.findMany({
      where: { deletedAt: null },
      orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
    }),
    db.service.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
  ]);
  return (
    <FaqBoard
      editable={can(user, "cms.edit")}
      services={services}
      faqs={faqs.map((f) => ({
        id: f.id,
        question: f.question,
        answer: f.answer,
        category: f.category,
        serviceId: f.serviceId,
        featured: f.featured,
        published: f.status === "PUBLISHED",
      }))}
    />
  );
}
