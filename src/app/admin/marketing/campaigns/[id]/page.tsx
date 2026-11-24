import { notFound } from "next/navigation";

import { CampaignEditor } from "@/components/admin/marketing/campaign-editor";
import { fmtDateTime, TableShell, td } from "@/components/admin/marketing/ui";
import { StatusChip } from "@/components/ui/status-chip";
import { EMPTY_RULES, parseRules } from "@/lib/marketing/segments";
import { providerConfigured } from "@/server/integrations/email-marketing";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { listSegments } from "@/server/services/marketing/segments";

export const metadata = { title: "Campaign" };

const DEFAULT_BODY =
  "Hi {{contact.firstName}},\n\nIt's been a while! Book a clean this month and we'll take care of the rest.\n\nThe Brightnest team";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("cms.edit", { resource: "/admin/marketing/campaigns" });
  const { id } = await params;
  if (id !== "new" && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const c = id === "new" ? null : await db.campaign.findFirst({ where: { id, deletedAt: null } });
  if (id !== "new" && !c) notFound();
  const [cities, segments, recipients] = await Promise.all([
    db.city.findMany({
      where: { deletedAt: null, active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    listSegments(),
    c && c.status !== "DRAFT"
      ? db.campaignRecipient.findMany({
          where: { campaignId: c.id },
          orderBy: { createdAt: "asc" },
          take: 300,
        })
      : [],
  ]);
  return (
    <div className="flex flex-col gap-6">
      <CampaignEditor
        canSend={can(user, "marketing.send")}
        cities={cities}
        segments={segments.map((s) => ({ id: s.id, name: s.name, rules: parseRules(s.rules) }))}
        providers={{
          MAILCHIMP: providerConfigured("MAILCHIMP"),
          BREVO: providerConfigured("BREVO"),
        }}
        initial={{
          id: c?.id,
          name: c?.name ?? "",
          subject: c?.subject ?? "",
          preheader: c?.preheader ?? "",
          body: c?.body ?? DEFAULT_BODY,
          ctaLabel: c?.ctaLabel ?? "Book a clean",
          ctaUrl: c?.ctaUrl ?? "/book",
          channel: c?.channel ?? "EMAIL",
          segmentId: c?.segmentId ?? "",
          rules: c ? parseRules(c.rules) : { ...EMPTY_RULES, oneTimeOnly: true, notSeenDays: 90 },
          status: c?.status ?? "DRAFT",
        }}
      />
      {recipients.length > 0 && (
        <section aria-labelledby="recipients-title" className="flex flex-col gap-3">
          <h2 id="recipients-title" className="font-display text-xl font-bold text-ink">
            Recipients
          </h2>
          <TableShell caption="Campaign recipients" head={["Email", "Status", "Sent"]}>
            {recipients.map((r) => (
              <tr
                key={r.id}
                className="border-b border-line last:border-0"
                data-recipient={r.email}
              >
                <td className={td}>
                  {r.firstName ? `${r.firstName} · ` : ""}
                  {r.email}
                </td>
                <td className={td}>
                  <StatusChip
                    kind="marketing"
                    status={
                      (r.status === "SKIPPED"
                        ? "hidden"
                        : r.status === "FAILED"
                          ? "void"
                          : r.status === "SENT"
                            ? "sent"
                            : "pending") as "sent"
                    }
                    label={r.status === "SKIPPED" ? `Skipped · ${r.skipReason ?? ""}` : undefined}
                  />
                </td>
                <td className={`${td} text-ink-2`}>{fmtDateTime(r.sentAt)}</td>
              </tr>
            ))}
          </TableShell>
        </section>
      )}
    </div>
  );
}
