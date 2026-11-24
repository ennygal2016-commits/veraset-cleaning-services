import { TimeOffForm } from "@/components/staff/time-actions";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { torontoYmd } from "@/server/services/pricing-time";

export const metadata = { title: "Time off" };

export default async function StaffTimeOff() {
  const user = await requirePermission("staffapp.access", { resource: "/staff/time-off" });
  const staff = await db.staff.findUnique({
    where: { userId: user.id },
    select: { timeOff: { orderBy: { startsAt: "desc" }, take: 20 } },
  });
  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="req-h"
        className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4"
      >
        <h2 id="req-h" className="font-display text-xl font-bold text-ink">
          Request time off
        </h2>
        <TimeOffForm />
      </section>
      <section aria-labelledby="mine-h" className="flex flex-col gap-2">
        <h2 id="mine-h" className="font-display text-xl font-bold text-ink">
          My requests
        </h2>
        <ul className="flex flex-col gap-2">
          {staff?.timeOff.map((t) => (
            <li
              key={t.id}
              className="flex items-center justify-between rounded-card border border-line bg-surface p-3 text-[15px]"
            >
              <span>
                {torontoYmd(t.startsAt)}
                {torontoYmd(t.startsAt) !== torontoYmd(new Date(t.endsAt.getTime() - 1))
                  ? ` → ${torontoYmd(new Date(t.endsAt.getTime() - 1))}`
                  : ""}
              </span>
              <span
                className={
                  t.status === "APPROVED"
                    ? "font-semibold text-green-dark"
                    : t.status === "DECLINED"
                      ? "font-semibold text-coral"
                      : "font-semibold text-sun-ink"
                }
              >
                {t.status.toLowerCase()}
              </span>
            </li>
          ))}
          {!staff?.timeOff.length && <li className="text-ink-2">No requests yet.</li>}
        </ul>
      </section>
    </div>
  );
}
