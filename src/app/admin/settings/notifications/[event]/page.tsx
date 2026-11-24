import { notFound } from "next/navigation";

import { NotificationTabs } from "@/components/admin/notifications/tabs";
import { TemplateEditor } from "@/components/admin/notifications/template-editor";
import { PageHeader } from "@/components/ui/page-header";
import { EVENT_BY_KEY, variablePaths, type NotifyChannel } from "@/lib/notify-events";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { templatesFor } from "@/server/services/notify/templates";

export const metadata = { title: "Edit notification" };

export default async function EditNotification({ params }: { params: Promise<{ event: string }> }) {
  const user = await requirePermission("settings.view", {
    resource: "/admin/settings/notifications",
  });
  const key = decodeURIComponent((await params).event);
  const def = EVENT_BY_KEY.get(key);
  if (!def) notFound();
  const templates = await templatesFor(key);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={def.label}
        description={def.description}
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Notifications", href: "/admin/settings/notifications" },
          { label: def.label },
        ]}
      />
      <NotificationTabs />
      <TemplateEditor
        event={key}
        label={def.label}
        canManage={can(user, "settings.manage")}
        variables={[
          "company.name",
          "company.phone",
          "company.email",
          "portalUrl",
          ...variablePaths(def.sample).filter((v) => !v.startsWith("company.")),
        ]}
        templates={(
          Object.entries(templates) as [
            NotifyChannel,
            NonNullable<(typeof templates)[NotifyChannel]>,
          ][]
        ).map(([channel, t]) => ({
          channel,
          subject: t.subject ?? "",
          body: t.body,
          enabled: t.enabled,
          edited: t.edited,
        }))}
      />
    </div>
  );
}
