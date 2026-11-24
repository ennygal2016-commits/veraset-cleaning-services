import Link from "next/link";

import { PageHeader } from "@/components/ui/page-header";
import { ACTION_LABEL, AUDIT_ACTIONS, auditQuery, parseAuditFilters } from "@/lib/settings/audit";
import { showValue } from "@/lib/settings/diff";
import { requirePermission } from "@/server/auth/current-user";
import { auditFilterOptions, listAudit } from "@/server/services/settings/audit-log";

export const metadata = { title: "Audit log" };
const field = "flex flex-col gap-1 text-sm font-semibold text-ink-2";
const control =
  "min-h-11 rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink";
const when = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

/** Append-only audit trail with before/after diffs (PRD §7.14). */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission("audit.view", { resource: "/admin/settings/audit" });
  const f = parseAuditFilters(await searchParams);
  const [{ rows, total, pages }, opts] = await Promise.all([listAudit(f), auditFilterOptions()]);
  const actorValue = f.actorId ?? f.actorType?.toLowerCase() ?? "";
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Audit log"
        description="Every create, update and delete, sensitive reveals and sign-in events. Entries can't be edited or deleted."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Audit log" },
        ]}
        actions={
          <a
            href={`/admin/settings/audit/export${auditQuery(f)}`}
            className="inline-flex min-h-11 items-center rounded-pill border border-line-strong bg-surface px-5 font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
          >
            Export CSV
          </a>
        }
      />
      <form
        method="get"
        aria-label="Filter the audit log"
        className="flex flex-wrap items-end gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <label className={field}>
          User
          <select name="actor" defaultValue={actorValue} className={control}>
            <option value="">Anyone</option>
            <option value="system">System</option>
            <option value="worker">Background worker</option>
            <option value="webhook">Webhook</option>
            {opts.actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name ?? a.email}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          Entity
          <select name="entity" defaultValue={f.entity ?? ""} className={control}>
            <option value="">Any</option>
            {opts.entities.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          Record id
          <input name="entityId" defaultValue={f.entityId ?? ""} className={`${control} w-44`} />
        </label>
        <label className={field}>
          Action
          <select name="action" defaultValue={f.action ?? ""} className={control}>
            <option value="">Any</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {ACTION_LABEL(a)}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          From
          <input type="date" name="from" defaultValue={f.from ?? ""} className={control} />
        </label>
        <label className={field}>
          To
          <input type="date" name="to" defaultValue={f.to ?? ""} className={control} />
        </label>
        <button
          type="submit"
          className="min-h-11 rounded-pill bg-ink px-5 font-semibold text-on-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          Apply
        </button>
        <Link
          href="/admin/settings/audit"
          className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-green underline"
        >
          Clear
        </Link>
      </form>
      <p className="text-sm text-ink-2" aria-live="polite">
        {total.toLocaleString("en-CA")} entries
      </p>
      <ol className="flex flex-col gap-2">
        {rows.map((r) => {
          const who = r.actor
            ? (r.actor.name ?? r.actor.email)
            : r.actorType === "USER"
              ? r.actorId
                ? "Deleted user"
                : "Visitor"
              : r.actorType === "WORKER"
                ? "Background worker"
                : r.actorType.charAt(0) + r.actorType.slice(1).toLowerCase();
          return (
            <li
              key={r.id}
              className="rounded-card-admin border border-line bg-surface"
              data-audit={r.id}
              data-entity={r.entityType}
              data-entity-id={r.entityId ?? ""}
            >
              <details>
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                  <time
                    dateTime={r.createdAt.toISOString()}
                    className="text-sm text-ink-2 tabular-nums"
                  >
                    {when.format(r.createdAt)}
                  </time>
                  <span className="font-semibold text-ink">{who}</span>
                  <span className="text-ink">{ACTION_LABEL(r.action)}</span>
                  <span className="text-ink">
                    {r.entityType}
                    {r.entityId ? (
                      <span className="text-ink-2">
                        {" "}
                        · {r.entityId.length > 40 ? `${r.entityId.slice(0, 8)}…` : r.entityId}
                      </span>
                    ) : null}
                  </span>
                  {r.changes.length > 0 && (
                    <span className="text-sm text-ink-2">
                      {r.changes.length} {r.changes.length === 1 ? "change" : "changes"}
                    </span>
                  )}
                </summary>
                <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
                  {r.changes.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[520px] text-sm" data-testid="audit-diff">
                        <caption className="sr-only">Changes</caption>
                        <thead>
                          <tr className="text-left text-ink-2">
                            <th scope="col" className="py-1 pr-3">
                              Field
                            </th>
                            <th scope="col" className="py-1 pr-3">
                              Before
                            </th>
                            <th scope="col" className="py-1">
                              After
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {r.changes.map((c) => (
                            <tr
                              key={c.path}
                              className="border-t border-line align-top"
                              data-field={c.path}
                            >
                              <th
                                scope="row"
                                className="py-2 pr-3 text-left font-mono text-xs font-normal text-ink"
                              >
                                {c.path}
                              </th>
                              <td className="py-2 pr-3 break-all">
                                <del
                                  className="bg-coral-tint text-coral decoration-coral/50"
                                  data-before
                                >
                                  {showValue(c.before)}
                                </del>
                              </td>
                              <td className="py-2 break-all">
                                <ins
                                  className="bg-green-tint text-green-dark no-underline"
                                  data-after
                                >
                                  {showValue(c.after)}
                                </ins>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-2">No field values recorded for this entry.</p>
                  )}
                  <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                    {r.reason && (
                      <>
                        <dt className="text-ink-2">Reason</dt>
                        <dd className="text-ink">{r.reason}</dd>
                      </>
                    )}
                    {r.entityId && (
                      <>
                        <dt className="text-ink-2">Record</dt>
                        <dd>
                          <Link
                            className="font-mono text-xs text-green underline"
                            href={`/admin/settings/audit${auditQuery({ entity: r.entityType, entityId: r.entityId })}`}
                          >
                            {r.entityId}
                          </Link>{" "}
                          <span className="text-ink-2">(full history)</span>
                        </dd>
                      </>
                    )}
                    {r.ipAddress && (
                      <>
                        <dt className="text-ink-2">IP address</dt>
                        <dd className="text-ink">{r.ipAddress}</dd>
                      </>
                    )}
                    {r.userAgent && (
                      <>
                        <dt className="text-ink-2">Device</dt>
                        <dd className="break-all text-ink-2">{r.userAgent.slice(0, 160)}</dd>
                      </>
                    )}
                  </dl>
                </div>
              </details>
            </li>
          );
        })}
        {!rows.length && (
          <li className="rounded-card-admin border border-line bg-surface px-4 py-8 text-center text-ink-2">
            No entries match these filters.
          </li>
        )}
      </ol>
      {pages > 1 && (
        <nav aria-label="Audit log pages" className="flex items-center gap-3">
          {f.page > 1 && (
            <Link
              className="inline-flex min-h-11 items-center rounded-pill border border-line-strong px-4 font-semibold text-ink"
              href={`/admin/settings/audit${auditQuery(f, { page: f.page - 1 })}`}
            >
              Newer
            </Link>
          )}
          <span className="text-sm text-ink-2">
            Page {f.page} of {pages}
          </span>
          {f.page < pages && (
            <Link
              className="inline-flex min-h-11 items-center rounded-pill border border-line-strong px-4 font-semibold text-ink"
              href={`/admin/settings/audit${auditQuery(f, { page: f.page + 1 })}`}
            >
              Older
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
