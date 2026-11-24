import { notFound } from "next/navigation";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { RoleEditor } from "@/components/admin/settings/user-forms";
import { PageHeader } from "@/components/ui/page-header";
import { groupPermissions } from "@/lib/settings/access";
import { deleteRoleAction } from "@/server/actions/settings-access";
import { requirePermission } from "@/server/auth/current-user";
import { PERMISSIONS } from "@/server/auth/permissions";
import { listRoles } from "@/server/services/settings/access";

export const metadata = { title: "Role" };

export default async function RolePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePermission("roles.manage", { resource: `/admin/settings/users/roles/${id}` });
  const roles = await listRoles();
  const role = id === "new" ? null : roles.find((r) => r.id === id);
  if (id !== "new" && !role) notFound();
  const groups = groupPermissions(PERMISSIONS.filter((p) => !p.key.startsWith("portal."))).map(
    (g) => ({
      module: g.module,
      items: g.items.map((p) => ({
        key: p.key,
        description: p.description,
        sensitive: "sensitive" in p ? p.sensitive : false,
      })),
    }),
  );
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={role?.name ?? "New custom role"}
        description={
          role && !role.editable
            ? "This role is fixed and can't be edited."
            : "Tick what people with this role may do. Sensitive permissions reveal encrypted data and are audited on every use."
        }
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Users & roles", href: "/admin/settings/users" },
          { label: role?.name ?? "New role" },
        ]}
        actions={
          role?.deletable ? (
            <ActionButton
              label="Delete role"
              tone="danger"
              confirm={`Delete ${role.name}?`}
              success="Deleted"
              run={deleteRoleAction.bind(null, role.id)}
            />
          ) : undefined
        }
      />
      <RoleEditor
        groups={groups}
        role={
          role
            ? {
                id: role.id,
                name: role.name,
                description: role.description ?? "",
                requires2fa: role.requires2fa,
                permissions: role.permissions,
                isSystem: role.isSystem,
                editable: role.editable,
              }
            : {
                id: null,
                name: "",
                description: "",
                requires2fa: true,
                permissions: ["admin.access", "dashboard.view"],
                isSystem: false,
                editable: true,
              }
        }
      />
    </div>
  );
}
