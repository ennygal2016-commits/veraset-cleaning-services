import { fmtDateTime } from "@/components/admin/marketing/ui";
import { RedirectManager } from "@/components/admin/marketing/redirect-manager";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listRedirects } from "@/server/services/marketing/cms-extras";

export const metadata = { title: "Redirects" };

export default async function RedirectsPage() {
  const user = await requirePermission("cms.view");
  const rows = await listRedirects();
  return (
    <RedirectManager
      editable={can(user, "cms.edit")}
      rows={rows.map((r) => ({
        id: r.id,
        fromPath: r.fromPath,
        toPath: r.toPath,
        permanent: r.permanent,
        hits: r.hits,
        lastHit: r.lastHitAt ? fmtDateTime(r.lastHitAt) : "",
        note: r.note,
      }))}
    />
  );
}
