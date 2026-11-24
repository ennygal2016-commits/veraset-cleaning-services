import Link from "next/link";

import { formatCents } from "@/lib/money";
import { Card } from "@/components/admin/clients/card";
import { PayRuleForm } from "@/components/admin/staff/hr-forms";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getStaffProfile } from "@/server/services/staff/profile";

export const metadata = { title: "Pay" };
type Rule = {
  id: string;
  name: string;
  type: string;
  hourlyRateCents: number | null;
  perJobCents: number | null;
  percentBps: number | null;
  mileageRateCents: number;
  paidTravel: boolean;
  effectiveFrom: Date;
  effectiveTo: Date | null;
};
const rate = (r: Rule) =>
  r.type === "HOURLY"
    ? `${formatCents(r.hourlyRateCents ?? 0)}/h`
    : r.type === "PER_JOB"
      ? `${formatCents(r.perJobCents ?? 0)} per job`
      : `${(r.percentBps ?? 0) / 100}% of job value`;

export default async function StaffPay({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("staff.view", { resource: "/admin/staff" });
  const s = (await getStaffProfile((await params).id))!;
  const periods = can(user, "payroll.view")
    ? await db.payPeriod.findMany({
        where: { timeEntries: { some: { staffId: s.id } } },
        orderBy: { startDate: "desc" },
        take: 6,
      })
    : [];
  const rules = s.payRules as Rule[];
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Card title="Pay rules">
        {s.defaultPayRule && (
          <p className="mb-3 text-[15px]">
            Default: <strong>{s.defaultPayRule.name}</strong> · {rate(s.defaultPayRule as Rule)}
            {s.defaultPayRule.mileageRateCents
              ? ` · mileage ${formatCents(s.defaultPayRule.mileageRateCents)}/km`
              : ""}
          </p>
        )}
        <ul className="flex flex-col gap-2 text-[15px]">
          {rules.map((r) => (
            <li key={r.id} className="rounded-xl border border-line p-3">
              <strong>{r.name}</strong> · {rate(r)}
              {r.paidTravel ? " · travel paid" : ""}
              <span className="block text-sm text-ink-muted">
                from {r.effectiveFrom.toISOString().slice(0, 10)}
                {r.effectiveTo ? ` to ${r.effectiveTo.toISOString().slice(0, 10)}` : ""}
              </span>
            </li>
          ))}
          {!rules.length && !s.defaultPayRule && (
            <li className="text-coral">
              No pay rule — this person can&apos;t be paid until one is added.
            </li>
          )}
        </ul>
        <p className="mt-3 text-xs text-ink-muted">
          Employees: overtime at 1.5× after 44 h a week and public holiday pay are added
          automatically. Contractors are paid by their rule only.
        </p>
      </Card>
      <div className="flex flex-col gap-5">
        {can(user, "staff.edit") && can(user, "payroll.view") && (
          <Card title="New pay rule">
            <PayRuleForm staffId={s.id} />
          </Card>
        )}
        {periods.length > 0 && (
          <Card title="Recent pay periods">
            <ul className="flex flex-col gap-1 text-[15px]">
              {periods.map((p) => (
                <li key={p.id}>
                  <Link className="text-green underline" href={`/admin/timesheets/${p.id}`}>
                    {p.startDate.toISOString().slice(0, 10)} –{" "}
                    {p.endDate.toISOString().slice(0, 10)}
                  </Link>{" "}
                  · {p.status.toLowerCase()}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
