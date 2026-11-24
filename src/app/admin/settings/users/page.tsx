import Link from "next/link";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { fmtDateTime } from "@/components/admin/marketing/ui";
import { InviteUserForm, UserAccessForm } from "@/components/admin/settings/user-forms";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { resendInviteAction, setUserActiveAction } from "@/server/actions/settings-access";
import { requirePermission } from "@/server/auth/current-user";
import { listRoles, listUsers } from "@/server/services/settings/access";

export const metadata = { title: "Users & roles" };
const card = "flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5";

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; role?: string; status?: string }>;
}) {
  const me = await requirePermission("roles.manage", { resource: "/admin/settings/users" });
  const sp = await searchParams;
  const [users, roles] = await Promise.all([listUsers(sp), listRoles()]);
  const officeRoles = roles.filter((r) => !["CLIENT", "CLIENT_CONTACT"].includes(r.key));
  const roleOpts = officeRoles.map((r) => ({
    key: r.key,
    name: r.name,
    requires2fa: r.requires2fa,
  }));
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Users & roles"
        description="Office and field logins. Role changes apply on the person's next click; deactivating signs them out everywhere."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Users & roles" },
        ]}
      />
      <section aria-labelledby="roles-h" className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="roles-h" className="font-display text-lg font-bold text-ink">
            Roles
          </h2>
          <Link
            href="/admin/settings/users/roles/new"
            className="inline-flex min-h-11 items-center rounded-pill border border-line-strong px-4 font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-green"
          >
            New custom role
          </Link>
        </div>
        <ul className="grid gap-2 md:grid-cols-2">
          {roles.map((r) => (
            <li key={r.id} data-role={r.key}>
              <Link
                href={`/admin/settings/users/roles/${r.id}`}
                className="flex min-h-11 flex-col rounded-card-admin border border-line px-4 py-3 hover:border-ink focus-visible:outline-2 focus-visible:outline-green"
              >
                <span className="font-semibold text-ink">
                  {r.name}{" "}
                  {!r.isSystem && <span className="text-sm font-normal text-ink-2">· custom</span>}
                </span>
                <span className="text-sm text-ink-2">
                  {r.holders} {r.holders === 1 ? "person" : "people"} · {r.permissions.length}{" "}
                  permissions{r.requires2fa ? " · 2FA required" : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="invite-h" className={card}>
        <h2 id="invite-h" className="font-display text-lg font-bold text-ink">
          Invite someone
        </h2>
        <p className="text-ink-2">
          They get an email to set a password (valid 7 days). Cleaners are usually added through
          Staff → Hiring instead.
        </p>
        <InviteUserForm roles={roleOpts} />
      </section>
      <section aria-labelledby="users-h" className="flex flex-col gap-3">
        <h2 id="users-h" className="font-display text-xl font-bold text-ink">
          People ({users.length})
        </h2>
        <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Filter users">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Search
            <input
              name="q"
              defaultValue={sp.q ?? ""}
              className="min-h-11 rounded-input border border-line-strong bg-surface px-3 text-ink"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Role
            <select
              name="role"
              defaultValue={sp.role ?? ""}
              className="min-h-11 rounded-input border border-line-strong bg-surface px-3 text-ink"
            >
              <option value="">Any office role</option>
              {officeRoles.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Status
            <select
              name="status"
              defaultValue={sp.status ?? ""}
              className="min-h-11 rounded-input border border-line-strong bg-surface px-3 text-ink"
            >
              <option value="">Any</option>
              <option value="ACTIVE">Active</option>
              <option value="INVITED">Invited</option>
              <option value="DEACTIVATED">Deactivated</option>
            </select>
          </label>
          <button
            type="submit"
            className="min-h-11 rounded-pill bg-ink px-5 font-semibold text-on-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
          >
            Filter
          </button>
        </form>
        <ul className="flex flex-col gap-2">
          {users.map((u) => {
            const keys = u.roles.map((r) => r.role.key);
            const name = u.name ?? u.email;
            return (
              <li
                key={u.id}
                className="rounded-card-admin border border-line bg-surface"
                data-user={u.email}
              >
                <details>
                  <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                    <span className="font-semibold text-ink">{name}</span>
                    <span className="text-sm text-ink-2">{u.email}</span>
                    <span className="text-sm text-ink-2">
                      {u.roles.map((r) => r.role.name).join(", ")}
                    </span>
                    <span className="ml-auto flex items-center gap-2">
                      <span className="text-sm text-ink-2">
                        {u.twoFactorEnabledAt ? "2FA on" : "2FA off"}
                      </span>
                      <StatusChip
                        kind="setting"
                        status={u.status === "ACTIVE" ? "ACTIVE" : u.status}
                      />
                    </span>
                  </summary>
                  <div className="flex flex-col gap-3 border-t border-line px-4 py-4">
                    <p className="text-sm text-ink-2">
                      Last sign-in {fmtDateTime(u.lastLoginAt)} · added {fmtDateTime(u.createdAt)}
                    </p>
                    <UserAccessForm
                      roles={roleOpts}
                      user={{
                        id: u.id,
                        name,
                        roleKeys: keys,
                        mfaRequired: u.mfaRequired,
                        roleRequires2fa: u.roles.some((r) => r.role.requires2fa),
                      }}
                    />
                    <div className="flex flex-wrap gap-2">
                      {u.status === "INVITED" && (
                        <ActionButton
                          label="Resend invite"
                          srLabel={name}
                          success="Invite sent"
                          run={resendInviteAction.bind(null, u.id)}
                        />
                      )}
                      {u.id !== me.id &&
                        (u.status === "DEACTIVATED" ? (
                          <ActionButton
                            label="Reactivate"
                            tone="primary"
                            srLabel={name}
                            success="Reactivated"
                            run={setUserActiveAction.bind(null, u.id, true)}
                          />
                        ) : (
                          <ActionButton
                            label="Deactivate"
                            tone="danger"
                            srLabel={name}
                            confirm={`Deactivate ${name}? They'll be signed out everywhere.`}
                            success="Deactivated"
                            run={setUserActiveAction.bind(null, u.id, false)}
                          />
                        ))}
                      <Link
                        href={`/admin/settings/audit?actor=${u.id}`}
                        className="inline-flex min-h-11 items-center px-3 text-sm font-semibold text-green underline"
                      >
                        Their activity
                      </Link>
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
