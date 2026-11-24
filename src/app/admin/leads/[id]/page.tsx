import { redirect } from "next/navigation";

import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

/** Deep links (notifications, dashboard, search) open the lead's drawer on the right board. */
export default async function LeadRedirect({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("leads.view", { resource: "/admin/leads" });
  const id = (await params).id;
  const lead = /^[0-9a-f-]{36}$/i.test(id)
    ? await db.lead.findUnique({ where: { id }, select: { pipeline: true } })
    : null;
  redirect(`/admin/leads?${lead?.pipeline === "HIRING" ? "pipeline=HIRING&" : ""}lead=${id}`);
}
