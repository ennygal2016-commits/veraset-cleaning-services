import { CannedReplies, SlaEditor } from "@/components/admin/settings/support-settings";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { getSlaPolicy, listCannedReplies } from "@/server/services/support/policy";

export const metadata = { title: "Support settings" };
const card = "flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5";

/** SLA policies per ticket type and priority, and the inbox's canned replies. */
export default async function SupportSettings() {
  // The support team manages canned replies; only owners (settings.manage) edit the SLA policy.
  const user = await requirePermission("support.view", { resource: "/admin/settings/support" });
  const [policy, canned] = await Promise.all([getSlaPolicy(), listCannedReplies()]);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Support"
        description="How fast tickets must be resolved, and the replies your team reuses."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Support" },
        ]}
      />
      <section aria-labelledby="sla-h" className={card}>
        <div>
          <h2 id="sla-h" className="font-display text-lg font-bold text-ink">
            SLA policy
          </h2>
          <p className="text-ink-2">
            Hours from when the ticket opens. Leave a type&apos;s cell blank to use the default for
            that priority. Changes apply to new tickets and to tickets whose type or priority
            changes.
          </p>
        </div>
        <SlaEditor policy={policy} canManage={can(user, "settings.manage")} />
      </section>
      <section aria-labelledby="canned-h" className={card}>
        <div>
          <h2 id="canned-h" className="font-display text-lg font-bold text-ink">
            Canned replies
          </h2>
          <p className="text-ink-2">
            Shown in the inbox composer. Write {"{{firstName}}"} to insert the client&apos;s first
            name.
          </p>
        </div>
        <CannedReplies items={canned} canEdit={can(user, "support.edit")} />
      </section>
    </div>
  );
}
