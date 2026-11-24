import Link from "next/link";

import { db } from "@/server/db";

export const metadata = { title: "Marketing" };

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Overview: what needs attention across the website and growth tools. */
export default async function MarketingOverview() {
  const now = new Date();
  const [pendingReviews, flagged, scheduled, drafts, campaigns, giftCards, avg] = await Promise.all(
    [
      db.review.count({ where: { status: "PENDING", deletedAt: null } }),
      db.referral.count({ where: { status: "FLAGGED" } }),
      Promise.all([
        db.cmsPage.count({ where: { status: "SCHEDULED", deletedAt: null } }),
        db.blogPost.count({ where: { status: "SCHEDULED", deletedAt: null } }),
        db.city.count({ where: { pageStatus: "SCHEDULED", deletedAt: null } }),
      ]).then(sum),
      Promise.all([
        db.cmsPage.count({ where: { status: "DRAFT", deletedAt: null } }),
        db.blogPost.count({ where: { status: "DRAFT", deletedAt: null } }),
        db.city.count({ where: { pageStatus: "DRAFT", deletedAt: null } }),
      ]).then(sum),
      db.campaign.count({ where: { status: { in: ["SCHEDULED", "SENDING"] }, deletedAt: null } }),
      db.giftCard.aggregate({
        where: { status: "ACTIVE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        _sum: { balanceCents: true },
      }),
      db.review.aggregate({
        where: { status: "PUBLISHED", isSample: false, deletedAt: null },
        _avg: { rating: true },
        _count: true,
      }),
    ],
  );
  const cards = [
    {
      href: "/admin/marketing/reviews?status=PENDING",
      label: "Reviews to moderate",
      value: String(pendingReviews),
      alert: pendingReviews > 0,
    },
    {
      href: "/admin/marketing/referrals?status=FLAGGED",
      label: "Referrals flagged",
      value: String(flagged),
      alert: flagged > 0,
    },
    { href: "/admin/marketing/pages", label: "Scheduled content", value: String(scheduled) },
    { href: "/admin/marketing/pages", label: "Drafts", value: String(drafts) },
    {
      href: "/admin/marketing/campaigns",
      label: "Campaigns scheduled or sending",
      value: String(campaigns),
    },
    {
      href: "/admin/marketing/gift-cards",
      label: "Active gift card balance",
      value: `$${((giftCards._sum.balanceCents ?? 0) / 100).toFixed(2)}`,
    },
    {
      href: "/admin/marketing/reviews",
      label: "Average rating (real reviews)",
      value: avg._count ? `${(avg._avg.rating ?? 0).toFixed(1)} · ${avg._count}` : "None yet",
    },
  ];
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((c) => (
        <li key={c.label}>
          <Link
            href={c.href}
            className="flex min-h-28 flex-col justify-between gap-2 rounded-card-admin border border-line bg-surface p-5 hover:border-ink focus-visible:outline-2 focus-visible:outline-green"
          >
            <span className="text-sm font-semibold text-ink-2">{c.label}</span>
            <span
              className={`font-display text-3xl font-bold ${c.alert ? "text-coral" : "text-ink"}`}
            >
              {c.value}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
