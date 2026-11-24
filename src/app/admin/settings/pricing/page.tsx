import Link from "next/link";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { FilterChips, fmtDateTime } from "@/components/admin/marketing/ui";
import { NewRuleForm, RuleChangeForm } from "@/components/admin/settings/rule-forms";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import {
  canCancelVersion,
  conditionLabel,
  currentVersion,
  formatAmount,
  RULE_GROUPS,
  scheduledVersions,
} from "@/lib/settings/pricing-rules";
import { cancelVersionAction, setRuleActiveAction } from "@/server/actions/settings";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { listRules } from "@/server/services/settings/pricing-rules";

export const metadata = { title: "Pricing rules" };

/** Versioned pricing rules. A change adds a version with an effective date; history is kept. */
export default async function PricingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ service?: string; group?: string }>;
}) {
  const user = await requirePermission("settings.view", { resource: "/admin/settings/pricing" });
  const canEdit = can(user, "settings.manage");
  const sp = await searchParams;
  const [rules, services] = await Promise.all([
    listRules(),
    db.service.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
  ]);
  const now = new Date();
  const group = RULE_GROUPS.find((g) => g.key === sp.group) ?? null;
  const service = services.find((s) => s.id === sp.service) ?? null;
  const shown = rules.filter(
    (r) =>
      (!group || group.types.includes(r.type)) &&
      (!service || r.serviceId === service.id || r.serviceId === null),
  );
  const href = (g: string | null, s: string | null) =>
    `/admin/settings/pricing${g || s ? `?${new URLSearchParams({ ...(g ? { group: g } : {}), ...(s ? { service: s } : {}) })}` : ""}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Pricing rules"
        description="Changes price the next quote immediately (or from the date you pick). Booked visits keep the price they were quoted."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Pricing" },
        ]}
        actions={
          <Link
            href="/admin/settings/pricing/simulator"
            className="inline-flex min-h-11 items-center rounded-pill bg-green px-5 font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
          >
            Price simulator
          </Link>
        }
      />
      <FilterChips
        label="Rule groups"
        current={group?.key ?? "all"}
        items={[
          { key: "all", label: "All", href: href(null, service?.id ?? null) },
          ...RULE_GROUPS.map((g) => ({
            key: g.key,
            label: g.label,
            href: href(g.key, service?.id ?? null),
          })),
        ]}
      />
      <FilterChips
        label="Service"
        current={service?.id ?? "all"}
        items={[
          { key: "all", label: "Every service", href: href(group?.key ?? null, null) },
          ...services.map((s) => ({
            key: s.id,
            label: s.name,
            href: href(group?.key ?? null, s.id),
          })),
        ]}
      />
      {RULE_GROUPS.filter((g) => !group || g === group).map((g) => {
        const list = shown.filter((r) => g.types.includes(r.type));
        if (!list.length) return null;
        return (
          <section key={g.key} aria-labelledby={`g-${g.key}`} className="flex flex-col gap-2">
            <h2 id={`g-${g.key}`} className="font-display text-xl font-bold text-ink">
              {g.label}
            </h2>
            <ul className="flex flex-col gap-2">
              {list.map((r) => {
                const cur = currentVersion(r.versions, now);
                const next = scheduledVersions(r.versions, now);
                const amountType = (cur ?? r.versions[0])?.amountType ?? "FIXED_CENTS";
                const cond = conditionLabel(
                  ((cur ?? r.versions[0])?.conditions ?? {}) as Record<string, unknown>,
                );
                return (
                  <li
                    key={r.id}
                    className="rounded-card-admin border border-line bg-surface"
                    data-rule={r.key}
                  >
                    <details>
                      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                        <span className="font-semibold text-ink">{r.name}</span>
                        <span className="text-sm text-ink-2">
                          {r.service?.name ?? "All services"}
                          {cond ? ` · ${cond}` : ""}
                        </span>
                        <span
                          className="ml-auto font-display text-lg font-bold text-ink tabular-nums"
                          data-current-amount
                        >
                          {cur ? formatAmount(cur.amountType, cur.amount) : "—"}
                        </span>
                        {next.map((v) => (
                          <StatusChip
                            key={v.id}
                            kind="setting"
                            status="SCHEDULED"
                            label={`${formatAmount(v.amountType, v.amount)} from ${fmtDateTime(v.validFrom)}`}
                          />
                        ))}
                        {!r.active && <StatusChip kind="setting" status="INACTIVE" />}
                      </summary>
                      <div className="flex flex-col gap-4 border-t border-line px-4 py-4">
                        {canEdit && (
                          <RuleChangeForm
                            ruleId={r.id}
                            ruleName={r.name}
                            amountType={amountType}
                            current={cur ? formatAmount(cur.amountType, cur.amount) : ""}
                          />
                        )}
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[560px] text-sm">
                            <caption className="sr-only">Version history for {r.name}</caption>
                            <thead>
                              <tr className="text-left text-ink-2">
                                <th scope="col" className="py-1 pr-3">
                                  Version
                                </th>
                                <th scope="col" className="py-1 pr-3">
                                  Amount
                                </th>
                                <th scope="col" className="py-1 pr-3">
                                  From
                                </th>
                                <th scope="col" className="py-1 pr-3">
                                  Until
                                </th>
                                <th scope="col" className="py-1 pr-3">
                                  Note
                                </th>
                                <th scope="col">
                                  <span className="sr-only">Actions</span>
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {r.versions.map((v) => (
                                <tr key={v.id} className="border-t border-line">
                                  <td className="py-2 pr-3">
                                    v{v.version}
                                    {cur?.id === v.id ? (
                                      <span className="ml-2 font-semibold text-green">
                                        in force
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="py-2 pr-3 tabular-nums">
                                    {formatAmount(v.amountType, v.amount)}
                                  </td>
                                  <td className="py-2 pr-3">{fmtDateTime(v.validFrom)}</td>
                                  <td className="py-2 pr-3">
                                    {v.validTo ? fmtDateTime(v.validTo) : "—"}
                                  </td>
                                  <td className="py-2 pr-3 text-ink-2">{v.note ?? ""}</td>
                                  <td className="py-2 text-right">
                                    {canEdit && canCancelVersion(v, r.versions, now) && (
                                      <ActionButton
                                        label="Cancel change"
                                        tone="danger"
                                        srLabel={`v${v.version}`}
                                        confirm="Cancel this scheduled change?"
                                        success="Cancelled"
                                        run={cancelVersionAction.bind(null, v.id)}
                                      />
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {canEdit && (
                          <div>
                            <ActionButton
                              label={r.active ? "Switch rule off" : "Switch rule on"}
                              tone={r.active ? "danger" : "primary"}
                              srLabel={r.name}
                              confirm={r.active ? `Stop applying ${r.name}?` : undefined}
                              success="Saved"
                              run={setRuleActiveAction.bind(null, r.id, !r.active)}
                            />
                          </div>
                        )}
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {canEdit && (
        <section
          aria-labelledby="new-rule-h"
          className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5"
        >
          <h2 id="new-rule-h" className="font-display text-lg font-bold text-ink">
            Add a rule
          </h2>
          <p className="text-ink-2">
            For example a seasonal surcharge on one service. A service-specific rule beats an
            all-services rule of the same type.
          </p>
          <NewRuleForm services={services} />
        </section>
      )}
    </div>
  );
}
