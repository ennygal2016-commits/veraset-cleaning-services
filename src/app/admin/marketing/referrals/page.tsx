import Link from "next/link";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { FilterChips, fmtDate, TableShell, td } from "@/components/admin/marketing/ui";
import { StatusChip } from "@/components/ui/status-chip";
import { formatCents } from "@/lib/money";
import { approveReferralAction, rejectReferralAction } from "@/server/actions/marketing-growth";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import {
  fraudLabels,
  listReferrals,
  referralSettings,
} from "@/server/services/marketing/referrals";

export const metadata = { title: "Referrals" };
const STATUSES = [
  ["", "All"],
  ["PENDING", "Waiting for first paid clean"],
  ["FLAGGED", "Flagged"],
  ["REWARDED", "Rewarded"],
  ["REJECTED", "Rejected"],
] as const;

export default async function ReferralsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requirePermission("cms.view");
  const sp = await searchParams;
  const status = STATUSES.some(([k]) => k === sp.status) ? sp.status! : "";
  const manage = can(user, "referrals.manage");
  const [rows, counts, settings] = await Promise.all([
    listReferrals(status || undefined),
    db.referral.groupBy({ by: ["status"], _count: true }),
    referralSettings(),
  ]);
  const count = (k: string) => counts.find((c) => c.status === k)?._count ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-2">
        Each client shares their link (/book?ref=CODE). When a new client&apos;s first clean is
        completed and paid, both get account credit: {formatCents(settings.rewardCents)} for the
        referrer, {formatCents(settings.refereeRewardCents)} for the friend. Same address, card,
        email or phone as the referrer flags it for review instead.
      </p>
      <FilterChips
        label="Referral status"
        current={status}
        items={STATUSES.map(([k, l]) => ({
          key: k,
          label: l,
          href: k ? `/admin/marketing/referrals?status=${k}` : "/admin/marketing/referrals",
          count: k ? count(k) : undefined,
          alert: k === "FLAGGED" && count("FLAGGED") > 0,
        }))}
      />
      <TableShell
        caption="Referrals"
        head={["Referrer", "Friend", "Status", "Checks", "Dates", ""]}
        minWidth={900}
        empty={rows.length ? null : "No referrals here."}
      >
        {rows.map((r) => (
          <tr key={r.id} className="border-b border-line last:border-0" data-referral={r.id}>
            <td className={td}>
              <Link
                href={`/admin/clients/${r.referrer.id}`}
                className="font-semibold text-ink underline"
              >
                {r.referrer.displayName}
              </Link>
            </td>
            <td className={td}>
              {r.referred ? (
                <Link
                  href={`/admin/clients/${r.referred.id}`}
                  className="font-semibold text-ink underline"
                >
                  {r.referred.displayName}
                </Link>
              ) : (
                (r.referredEmail ?? "—")
              )}
            </td>
            <td className={td}>
              <StatusChip kind="marketing" status={r.status.toLowerCase() as "pending"} />
              {r.note && <span className="block text-xs text-ink-muted">{r.note}</span>}
            </td>
            <td className={`${td} text-sm ${r.fraudFlags.length ? "text-coral" : "text-ink-2"}`}>
              {r.fraudFlags.length
                ? fraudLabels(r.fraudFlags).join("; ")
                : r.status === "REWARDED"
                  ? "Passed"
                  : "—"}
            </td>
            <td className={`${td} text-sm text-ink-2`}>
              Joined {fmtDate(r.createdAt)}
              {r.rewardedAt ? ` · rewarded ${fmtDate(r.rewardedAt)}` : ""}
            </td>
            <td className={td}>
              {manage && r.status === "FLAGGED" && (
                <div className="flex gap-1">
                  <ActionButton
                    label="Approve"
                    tone="primary"
                    srLabel={`referral of ${r.referred?.displayName ?? ""}`}
                    reason="Why is this referral genuine?"
                    success="Credits issued to both clients"
                    run={approveReferralAction.bind(null, r.id)}
                  />
                  <ActionButton
                    label="Reject"
                    tone="danger"
                    srLabel={`referral of ${r.referred?.displayName ?? ""}`}
                    reason="Reason for rejecting"
                    success="Rejected"
                    run={rejectReferralAction.bind(null, r.id)}
                  />
                </div>
              )}
            </td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}
