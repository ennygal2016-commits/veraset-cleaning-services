/** Portal home: next clean, balance, recent cleans, plan, open requests, referral link. */
import "server-only";

import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";
import {
  ensureReferralCode,
  referralSettings,
  referralUrl,
} from "@/server/services/marketing/referrals";

import { bookingInclude } from "./bookings";
import { billingSummary } from "./invoices";
import { changeTerms, parsePolicy } from "./policy";
import { jobWhere, planWhere, ticketWhere, type PortalScope } from "./scope-where";

export async function getDashboard(scope: PortalScope, now = new Date()) {
  const [next, recent, plans, openTickets, billing, referral, policyRow] = await Promise.all([
    db.job.findFirst({
      where: jobWhere(scope, {
        status: { in: ["REQUESTED", "CONFIRMED", "SCHEDULED", "EN_ROUTE", "IN_PROGRESS"] },
        windowEnd: { gte: now },
      }),
      orderBy: { windowStart: "asc" },
      include: bookingInclude,
    }),
    db.job.findMany({
      where: jobWhere(scope, { status: { in: ["COMPLETED", "INVOICED", "PAID"] } }),
      orderBy: { windowStart: "desc" },
      take: 4,
      select: {
        id: true,
        number: true,
        windowStart: true,
        rating: true,
        totalCents: true,
        service: { select: { name: true } },
      },
    }),
    db.recurringPlan.findMany({
      where: planWhere(scope, { status: { in: ["ACTIVE", "PAUSED"] } }),
      include: {
        service: { select: { name: true } },
        property: { select: { line1: true, label: true } },
      },
      take: 3,
    }),
    db.ticket.findMany({
      where: ticketWhere(scope, { status: { in: ["OPEN", "PENDING", "IN_PROGRESS"] } }),
      orderBy: { updatedAt: "desc" },
      take: 3,
      select: { id: true, number: true, subject: true, status: true, updatedAt: true },
    }),
    billingSummary(scope),
    scope.restricted ? null : referralFor(scope),
    db.setting.findUnique({ where: { key: "policy.cancellation" } }),
  ]);
  const team = next
    ? await Promise.all(
        next.assignments.map(async (a) => ({
          name: a.staff.preferredName ?? a.staff.firstName,
          photoUrl: a.staff.photoKey ? await signedReadUrl(a.staff.photoKey, 600) : null,
        })),
      )
    : [];
  return {
    next,
    nextTerms: next ? changeTerms(next, now, parsePolicy(policyRow?.value)) : null,
    team,
    recent,
    plans,
    openTickets,
    billing,
    referral,
  };
}

/** One referral code per client; the link pre-fills the booking wizard. */
export async function referralFor(scope: PortalScope) {
  const code = await ensureReferralCode(scope.clientId).catch(() => null);
  const [rewarded, settings] = await Promise.all([
    db.referral.count({ where: { referrerClientId: scope.clientId, status: "REWARDED" } }),
    referralSettings(),
  ]);
  return code && settings.enabled
    ? { code, url: referralUrl(code), rewarded, rewardCents: settings.rewardCents }
    : null;
}
