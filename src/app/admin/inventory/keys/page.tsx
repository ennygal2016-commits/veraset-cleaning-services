import Link from "next/link";

import { heldFor, keyOverdue } from "@/lib/inventory";
import { cn } from "@/lib/utils";
import { AddKeyDialog } from "@/components/admin/inventory/key-actions";
import { nativeSelectClass as sel } from "@/components/admin/leads/native-select";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { listKeys } from "@/server/services/inventory/keys";

export const metadata = { title: "Key register" };
const VIEWS = [
  ["active", "In use"],
  ["office", "In the office"],
  ["out", "Signed out"],
  ["overdue", "Out > 24 h"],
  ["all", "All"],
] as const;
const STATUS: Record<string, string> = {
  IN_OFFICE: "In office",
  CHECKED_OUT: "Signed out",
  RETURNED_TO_CLIENT: "Returned to client",
  LOST: "Lost",
};

export default async function KeysPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; q?: string }>;
}) {
  const user = await requirePermission("inventory.view", { resource: "/admin/inventory/keys" });
  const sp = await searchParams;
  const view = VIEWS.some(([k]) => k === sp.view) ? sp.view! : "active";
  const now = new Date();
  const edit = can(user, "inventory.edit");
  const [{ rows, counts }, properties] = await Promise.all([
    listKeys({ view, q: sp.q?.slice(0, 60) }, now),
    edit
      ? db.property.findMany({
          where: {
            deletedAt: null,
            client: { deletedAt: null, status: { in: ["ACTIVE", "PAUSED"] } },
          },
          orderBy: { line1: "asc" },
          take: 500,
          select: { id: true, line1: true, city: true, client: { select: { displayName: true } } },
        })
      : [],
  ]);
  const count = (k: string) =>
    k === "office"
      ? counts.IN_OFFICE
      : k === "out"
        ? counts.CHECKED_OUT
        : k === "overdue"
          ? counts.overdue
          : null;
  const chip = (a: boolean, alert = false) =>
    cn(
      "inline-flex min-h-11 items-center gap-2 rounded-pill border px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
      a
        ? "border-ink bg-ink text-on-ink"
        : alert
          ? "border-coral bg-coral-tint text-coral"
          : "border-line-strong bg-surface text-ink hover:border-ink",
    );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Key filter" className="flex flex-wrap gap-2">
          {VIEWS.map(([k, v]) => (
            <Link
              key={k}
              href={`/admin/inventory/keys?view=${k}`}
              aria-current={view === k ? "page" : undefined}
              className={chip(view === k, k === "overdue" && (counts.overdue ?? 0) > 0)}
            >
              {v}
              {count(k) !== null && <span className="tabular-nums">{count(k) ?? 0}</span>}
            </Link>
          ))}
        </nav>
        {edit && (
          <AddKeyDialog
            properties={properties.map((p) => ({
              id: p.id,
              name: `${p.client.displayName} · ${p.line1}, ${p.city}`,
            }))}
          />
        )}
      </div>
      <form method="get" aria-label="Search keys" className="flex items-end gap-2">
        <input type="hidden" name="view" value={view} />
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
          Search
          <input
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder="Tag, client or street"
            className={`${sel} w-64`}
          />
        </label>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          Search
        </button>
      </form>
      <div className="overflow-x-auto rounded-card-admin border border-line bg-surface">
        <table className="w-full min-w-[720px] text-[15px]">
          <caption className="sr-only">Client keys</caption>
          <thead>
            <tr className="border-b border-line bg-admin-ground text-left text-sm text-ink-2">
              <th className="px-4 py-3 font-semibold">Tag</th>
              <th className="px-4 py-3 font-semibold">Client</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Holder</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => {
              const late = keyOverdue(k.checkedOutAt, now);
              return (
                <tr key={k.id} className="border-b border-line last:border-0" data-key={k.tag}>
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/inventory/keys/${k.id}`}
                      className="font-semibold text-ink underline"
                    >
                      {k.tag}
                    </Link>
                    {k.description && (
                      <span className="block text-xs text-ink-muted">{k.description}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/clients/${k.client.id}/properties`} className="underline">
                      {k.client.displayName}
                    </Link>
                    <span className="block text-xs text-ink-muted">
                      {k.property.line1}, {k.property.city}
                    </span>
                  </td>
                  <td
                    className={cn(
                      "px-4 py-3 font-semibold",
                      late ? "text-coral" : k.status === "LOST" ? "text-coral" : "text-ink-2",
                    )}
                  >
                    {STATUS[k.status]}
                    {k.checkedOutAt && (
                      <span className="block text-xs font-normal">
                        {late ? "Overdue · " : ""}out {heldFor(k.checkedOutAt, now)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {k.holder ? (
                      <Link href={`/admin/staff/${k.holder.id}`} className="underline">
                        {k.holder.firstName} {k.holder.lastName}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-ink-2">
                  No keys here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
