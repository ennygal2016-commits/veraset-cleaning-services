import Link from "next/link";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { fmtDateTime, primaryBtn, TableShell, td } from "@/components/admin/marketing/ui";
import { StatusChip } from "@/components/ui/status-chip";
import {
  cancelCampaignAction,
  deleteSegmentAction,
  duplicateCampaignAction,
} from "@/server/actions/marketing-growth";
import { describeRules, parseRules } from "@/lib/marketing/segments";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { listSegments } from "@/server/services/marketing/segments";

export const metadata = { title: "Email campaigns" };

export default async function CampaignsPage() {
  const user = await requirePermission("cms.view");
  const edit = can(user, "cms.edit");
  const send = can(user, "marketing.send");
  const [rows, segments] = await Promise.all([
    db.campaign.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 100 }),
    listSegments(),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-ink-2">
          Only clients who agreed to marketing email are ever included, and every message has a
          one-click unsubscribe (CASL).
        </p>
        {edit && (
          <Link href="/admin/marketing/campaigns/new" className={primaryBtn}>
            New campaign
          </Link>
        )}
      </div>
      <TableShell
        caption="Campaigns"
        head={["Campaign", "Status", "Audience", "Results", ""]}
        minWidth={900}
        empty={rows.length ? null : "No campaigns yet."}
      >
        {rows.map((c) => (
          <tr key={c.id} className="border-b border-line last:border-0" data-campaign={c.name}>
            <td className={td}>
              <Link
                href={`/admin/marketing/campaigns/${c.id}`}
                className="font-semibold text-ink underline"
              >
                {c.name}
              </Link>
              <span className="block text-xs text-ink-muted">{c.subject}</span>
            </td>
            <td className={td}>
              <StatusChip kind="marketing" status={c.status.toLowerCase() as "draft"} />
              <span className="block text-xs text-ink-muted">
                {c.status === "SCHEDULED"
                  ? fmtDateTime(c.scheduledAt)
                  : c.sentAt
                    ? fmtDateTime(c.sentAt)
                    : ""}
                {c.channel !== "EMAIL"
                  ? ` · ${c.channel === "MAILCHIMP" ? "Mailchimp" : "Brevo"}`
                  : ""}
              </span>
            </td>
            <td className={`${td} text-sm text-ink-2`}>{describeRules(parseRules(c.rules))}</td>
            <td className={`${td} text-sm text-ink-2 tabular-nums`}>
              {c.recipientCount
                ? `${c.sentCount} sent · ${c.skippedCount} skipped${c.failedCount ? ` · ${c.failedCount} failed` : ""}`
                : "—"}
            </td>
            <td className={td}>
              <div className="flex gap-1">
                {edit && (
                  <ActionButton
                    label="Duplicate"
                    srLabel={c.name}
                    success="Duplicated"
                    run={duplicateCampaignAction.bind(null, c.id)}
                  />
                )}
                {send && ["DRAFT", "SCHEDULED"].includes(c.status) && (
                  <ActionButton
                    label="Cancel"
                    tone="danger"
                    srLabel={c.name}
                    confirm={`Cancel ${c.name}?`}
                    success="Cancelled"
                    run={cancelCampaignAction.bind(null, c.id)}
                  />
                )}
              </div>
            </td>
          </tr>
        ))}
      </TableShell>
      <section aria-labelledby="segments-title" className="flex flex-col gap-3">
        <h2 id="segments-title" className="font-display text-xl font-bold text-ink">
          Saved segments
        </h2>
        <ul className="flex flex-col gap-2">
          {segments.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-card-admin border border-line bg-surface px-4 py-3"
            >
              <span>
                <strong className="text-ink">{s.name}</strong>{" "}
                <span className="text-sm text-ink-2">· {describeRules(parseRules(s.rules))}</span>
              </span>
              {edit && (
                <ActionButton
                  label="Delete"
                  tone="danger"
                  srLabel={s.name}
                  confirm={`Delete segment ${s.name}?`}
                  success="Deleted"
                  run={deleteSegmentAction.bind(null, s.id)}
                />
              )}
            </li>
          ))}
          {!segments.length && (
            <li className="text-ink-2">Save an audience from a campaign to reuse it.</li>
          )}
        </ul>
      </section>
    </div>
  );
}
