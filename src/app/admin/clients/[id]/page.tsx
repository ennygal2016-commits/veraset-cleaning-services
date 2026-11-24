import { Briefcase, DollarSign, Star, Wallet } from "lucide-react";

import { formatCents } from "@/lib/money";
import {
  ActivityFeed,
  ContactCard,
  CreditsCard,
  PlanCard,
  PropertyCard,
} from "@/components/admin/clients/overview-cards";
import { PreferencesCard } from "@/components/admin/clients/preferences-card";
import { StatCard } from "@/components/ui/stat-card";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getActivity, getClientHeader, getOverview } from "@/server/services/clients/profile";

export const metadata = { title: "Client" };

export default async function ClientOverview({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("clients.view", { resource: "/admin/clients" });
  const { id } = await params;
  const [c, o, activity, staff, next] = await Promise.all([
    getClientHeader(id),
    getOverview(id),
    getActivity(id),
    db.staff.findMany({
      where: { status: "ACTIVE", deletedAt: null },
      orderBy: { firstName: "asc" },
      select: { id: true, firstName: true, lastName: true, preferredName: true },
    }),
    db.job.findFirst({
      where: {
        clientId: id,
        status: { in: ["CONFIRMED", "SCHEDULED"] },
        windowStart: { gt: new Date() },
      },
      orderBy: { windowStart: "asc" },
      select: { id: true, number: true, windowStart: true },
    }),
  ]);
  if (!c) return null; // layout already 404s
  const s = c.stats;
  const billing =
    [c.billingLine1, c.billingLine2, c.billingCity, c.billingPostalCode]
      .filter(Boolean)
      .join(", ") || null;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Lifetime value"
          value={formatCents(s.lifetimeCents)}
          hint="Payments received, less refunds"
          icon={DollarSign}
        />
        <StatCard
          label="Average rating"
          value={s.avgRating ? `${s.avgRating.toFixed(1)} / 5` : "—"}
          hint={`${s.ratings} rating${s.ratings === 1 ? "" : "s"}`}
          icon={Star}
        />
        <StatCard label="Completed jobs" value={String(s.jobs)} icon={Briefcase} />
        <StatCard
          label="Balance"
          value={formatCents(s.balanceCents)}
          hint={s.balanceCents > 0 ? "Owing on open invoices" : "Nothing owing"}
          icon={Wallet}
        />
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="flex flex-col gap-5">
          <ContactCard contacts={c.contacts} client={{ email: c.email, phone: c.phone, billing }} />
          {o.properties[0] ? (
            <PropertyCard
              p={o.properties[0]}
              canReveal={can(user, "property.access.reveal")}
              more={o.properties.length - 1}
            />
          ) : null}
        </div>
        <div className="flex flex-col gap-5">
          <PlanCard
            plans={c.plans}
            nextVisit={next ? { at: next.windowStart, number: next.number, id: next.id } : null}
          />
          <PreferencesCard
            clientId={c.id}
            canEdit={can(user, "clients.edit")}
            prefs={o.preferences}
            staff={staff.map((x) => ({
              id: x.id,
              name: `${x.preferredName ?? x.firstName} ${x.lastName}`,
            }))}
            properties={o.properties.map((p) => ({ id: p.id, label: p.label ?? p.line1 }))}
          />
          <CreditsCard
            clientId={c.id}
            creditCents={c.creditBalanceCents}
            credits={o.credits}
            referrals={o.referrals}
            giftCards={o.giftCards}
          />
        </div>
        <ActivityFeed items={activity} />
      </div>
    </div>
  );
}
