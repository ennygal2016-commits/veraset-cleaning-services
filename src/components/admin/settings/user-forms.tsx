"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { inputClass, labelClass, primaryBtn, secondaryBtn } from "@/components/admin/marketing/ui";
import {
  inviteUserAction,
  saveRoleAction,
  setMfaRequiredAction,
  setUserRolesAction,
} from "@/server/actions/settings-access";

type RoleOpt = { key: string; name: string; requires2fa: boolean };

function useRun() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const run = (
    fn: () => Promise<{ ok: boolean; error?: string }>,
    ok: string,
    after?: () => void,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error ?? "That didn't work.");
      toast.success(ok);
      after?.();
      router.refresh();
    });
  return { pending, run };
}

export function InviteUserForm({ roles }: { roles: RoleOpt[] }) {
  const { pending, run } = useRun();
  const blank = { name: "", email: "", roleKeys: [] as string[], mfaRequired: false };
  const [f, setF] = React.useState(blank);
  return (
    <form
      aria-label="Invite a user"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => inviteUserAction(f),
          `Invite sent to ${f.email}`,
          () => setF(blank),
        );
      }}
      className="grid gap-3 sm:grid-cols-2"
    >
      <label className={labelClass}>
        Name
        <input
          className={inputClass}
          required
          minLength={2}
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
      </label>
      <label className={labelClass}>
        Email
        <input
          type="email"
          className={inputClass}
          required
          value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
      </label>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-semibold text-ink-2">Roles</legend>
        <div className="flex flex-wrap gap-x-5">
          {roles.map((r) => (
            <label
              key={r.key}
              className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink"
            >
              <input
                type="checkbox"
                className="size-5 accent-green"
                checked={f.roleKeys.includes(r.key)}
                onChange={(e) =>
                  setF({
                    ...f,
                    roleKeys: e.target.checked
                      ? [...f.roleKeys, r.key]
                      : f.roleKeys.filter((k) => k !== r.key),
                  })
                }
              />
              {r.name}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink sm:col-span-2">
        <input
          type="checkbox"
          className="size-5 accent-green"
          checked={f.mfaRequired}
          onChange={(e) => setF({ ...f, mfaRequired: e.target.checked })}
        />
        Require two-factor sign-in (always on for owner, office manager and finance)
      </label>
      <div className="sm:col-span-2">
        <button type="submit" className={primaryBtn} disabled={pending}>
          {pending ? "Sending…" : "Send invite"}
        </button>
      </div>
    </form>
  );
}

/** Inline role assignment + forced 2FA for one user. */
export function UserAccessForm({
  user,
  roles,
}: {
  user: {
    id: string;
    name: string;
    roleKeys: string[];
    mfaRequired: boolean;
    roleRequires2fa: boolean;
  };
  roles: RoleOpt[];
}) {
  const { pending, run } = useRun();
  const [keys, setKeys] = React.useState(user.roleKeys);
  const changed = JSON.stringify([...keys].sort()) !== JSON.stringify([...user.roleKeys].sort());
  return (
    <div className="flex flex-col gap-3">
      <fieldset disabled={pending}>
        <legend className="text-sm font-semibold text-ink-2">Roles for {user.name}</legend>
        <div className="flex flex-wrap gap-x-5">
          {roles.map((r) => (
            <label
              key={r.key}
              className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink"
            >
              <input
                type="checkbox"
                className="size-5 accent-green"
                checked={keys.includes(r.key)}
                onChange={(e) =>
                  setKeys(e.target.checked ? [...keys, r.key] : keys.filter((k) => k !== r.key))
                }
              />
              {r.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={secondaryBtn}
          disabled={!changed || pending}
          onClick={() => run(() => setUserRolesAction(user.id, keys), "Roles updated")}
        >
          Save roles
        </button>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            className="size-5 accent-green"
            disabled={pending || user.roleRequires2fa}
            checked={user.mfaRequired || user.roleRequires2fa}
            onChange={(e) =>
              run(
                () => setMfaRequiredAction(user.id, e.target.checked),
                e.target.checked ? "Two-factor required" : "Two-factor no longer forced",
              )
            }
          />
          Force two-factor sign-in{user.roleRequires2fa ? " (required by role)" : ""}
        </label>
      </div>
    </div>
  );
}

type PermGroup = {
  module: string;
  items: { key: string; description: string; sensitive?: boolean }[];
};

export function RoleEditor({
  role,
  groups,
}: {
  role: {
    id: string | null;
    name: string;
    description: string;
    requires2fa: boolean;
    permissions: string[];
    isSystem: boolean;
    editable: boolean;
  };
  groups: PermGroup[];
}) {
  const { pending, run } = useRun();
  const router = useRouter();
  const [f, setF] = React.useState({
    name: role.name,
    description: role.description,
    requires2fa: role.requires2fa,
    permissions: role.permissions,
  });
  const toggle = (k: string, on: boolean) =>
    setF((s) => ({
      ...s,
      permissions: on ? [...s.permissions, k] : s.permissions.filter((x) => x !== k),
    }));
  return (
    <form
      aria-label={role.id ? `Edit ${role.name}` : "New role"}
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveRoleAction(role.id, f).then((r) => {
              if (r.ok && !role.id && r.id) router.push(`/admin/settings/users/roles/${r.id}`);
              return r;
            }),
          role.id ? "Role saved" : "Role created",
        );
      }}
      className="flex flex-col gap-5"
    >
      <fieldset disabled={!role.editable || pending} className="flex flex-col gap-5">
        <div className="grid gap-3 rounded-card-admin border border-line bg-surface p-5 sm:grid-cols-2">
          <label className={labelClass}>
            Name
            <input
              className={inputClass}
              required
              minLength={3}
              maxLength={60}
              disabled={role.isSystem}
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </label>
          <label className={labelClass}>
            Description
            <input
              className={inputClass}
              maxLength={200}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink sm:col-span-2">
            <input
              type="checkbox"
              className="size-5 accent-green"
              checked={f.requires2fa}
              onChange={(e) => setF({ ...f, requires2fa: e.target.checked })}
            />
            Everyone with this role must use two-factor sign-in
          </label>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((g) => (
            <fieldset
              key={g.module}
              className="rounded-card-admin border border-line bg-surface p-4"
            >
              <legend className="px-1 font-display font-bold text-ink capitalize">
                {g.module}
              </legend>
              {g.items.map((p) => (
                <label
                  key={p.key}
                  className="flex min-h-11 items-start gap-3 py-1 text-sm text-ink"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 shrink-0 accent-green"
                    checked={f.permissions.includes(p.key)}
                    onChange={(e) => toggle(p.key, e.target.checked)}
                  />
                  <span className="flex flex-col">
                    <span className="font-semibold">
                      {p.description}
                      {p.sensitive ? " (sensitive — every use is audited)" : ""}
                    </span>
                    <code className="text-xs text-ink-muted">{p.key}</code>
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </fieldset>
      {role.editable && (
        <div>
          <button type="submit" className={primaryBtn} disabled={pending}>
            {role.id ? "Save role" : "Create role"}
          </button>
        </div>
      )}
    </form>
  );
}
