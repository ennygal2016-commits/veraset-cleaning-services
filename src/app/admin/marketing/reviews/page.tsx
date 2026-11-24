import { Star } from "lucide-react";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { FilterChips, fmtDate } from "@/components/admin/marketing/ui";
import { StatusChip } from "@/components/ui/status-chip";
import { googleBusinessConfigured } from "@/server/integrations/google-business";
import { importGoogleReviewsAction, moderateReviewAction } from "@/server/actions/marketing";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { listReviewsAdmin } from "@/server/services/marketing/reviews";

export const metadata = { title: "Reviews" };
const STATUSES = [
  ["", "All"],
  ["PENDING", "To moderate"],
  ["PUBLISHED", "Published"],
  ["HIDDEN", "Hidden"],
] as const;

export default async function ReviewsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; source?: string; q?: string }>;
}) {
  const user = await requirePermission("cms.view");
  const sp = await searchParams;
  const status = STATUSES.some(([k]) => k === sp.status) ? sp.status! : "";
  const edit = can(user, "cms.edit");
  const [{ rows, counts, average, publishedCount }, sync] = await Promise.all([
    listReviewsAdmin({ status, source: sp.source, q: sp.q?.slice(0, 60) }),
    db.setting.findUnique({ where: { key: "reviews.googleSync" } }),
  ]);
  const last = (sync?.value as { lastSyncAt?: string } | null)?.lastSyncAt;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterChips
          label="Review status"
          current={status}
          items={STATUSES.map(([k, l]) => ({
            key: k,
            label: l,
            href: k ? `/admin/marketing/reviews?status=${k}` : "/admin/marketing/reviews",
            count: k ? (counts[k] ?? 0) : undefined,
            alert: k === "PENDING" && (counts.PENDING ?? 0) > 0,
          }))}
        />
        <div className="flex flex-wrap items-center gap-3 text-sm text-ink-2">
          <span data-testid="site-average">
            Site average:{" "}
            <strong className="text-ink">
              {average ? `${average.toFixed(1)} ★ from ${publishedCount}` : "no published reviews"}
            </strong>
          </span>
          {edit && googleBusinessConfigured() && (
            <ActionButton
              label="Import from Google"
              tone="primary"
              success="Google reviews imported"
              run={importGoogleReviewsAction}
            />
          )}
          {!googleBusinessConfigured() && (
            <span>Google import: add GOOGLE_BUSINESS_* settings</span>
          )}
          {last && <span>Last import {fmtDate(last)}</span>}
        </div>
      </div>
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex flex-col gap-2 rounded-card-admin border border-line bg-surface p-5"
            data-review={r.id}
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex" aria-label={`${r.rating} out of 5 stars`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    aria-hidden
                    className={
                      n <= r.rating ? "size-4 fill-sun text-sun" : "size-4 text-line-strong"
                    }
                  />
                ))}
              </span>
              <span className="font-semibold text-ink">{r.authorName}</span>
              <span className="text-sm text-ink-2">
                {r.source === "GOOGLE"
                  ? "Google"
                  : `Verified booking${r.job ? ` J-${r.job.number}` : ""}`}{" "}
                · {fmtDate(r.reviewedAt)}
                {r.service ? ` · ${r.service.name}` : ""}
                {r.city ? ` · ${r.city.name}` : ""}
              </span>
              <StatusChip kind="marketing" status={r.status.toLowerCase() as "pending"} />
              {r.featured && (
                <span className="rounded-pill bg-sun-tint px-2 py-0.5 text-xs font-semibold text-sun-ink">
                  Featured
                </span>
              )}
              {r.isSample && (
                <span className="rounded-pill bg-neutral-tint px-2 py-0.5 text-xs font-semibold text-ink-2">
                  Sample
                </span>
              )}
            </div>
            <p className="text-ink">{r.body}</p>
            {r.source === "INTERNAL" && !r.publishConsent && (
              <p className="text-sm text-sun-ink">No consent to publish: keep internal.</p>
            )}
            {edit && (
              <div className="flex flex-wrap gap-1">
                {r.status !== "PUBLISHED" && (r.source === "GOOGLE" || r.publishConsent) && (
                  <ActionButton
                    label="Approve"
                    tone="primary"
                    srLabel={`review by ${r.authorName}`}
                    success="Published"
                    run={moderateReviewAction.bind(null, r.id, "approve")}
                  />
                )}
                {r.status !== "HIDDEN" && (
                  <ActionButton
                    label="Hide"
                    srLabel={`review by ${r.authorName}`}
                    success="Hidden"
                    run={moderateReviewAction.bind(null, r.id, "hide")}
                  />
                )}
                {r.status === "PUBLISHED" && (
                  <ActionButton
                    label={r.featured ? "Unfeature" : "Feature"}
                    srLabel={`review by ${r.authorName}`}
                    success="Updated"
                    run={moderateReviewAction.bind(
                      null,
                      r.id,
                      r.featured ? "unfeature" : "feature",
                    )}
                  />
                )}
              </div>
            )}
          </li>
        ))}
        {!rows.length && <li className="py-8 text-center text-ink-2">No reviews here.</li>}
      </ul>
    </div>
  );
}
