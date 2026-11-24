import { cn } from "@/lib/utils";
import { CancelRequestButton, SupplyRequestForm } from "@/components/staff/app/supply-request-form";
import { requirePermission } from "@/server/auth/current-user";
import { mySupplyRequests, requestableItems } from "@/server/services/inventory/requests";

export const metadata = { title: "Supplies" };
const at = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Waiting for the office", cls: "bg-sun-tint text-sun-ink" },
  APPROVED: { label: "Approved, being packed", cls: "bg-blue-tint text-blue" },
  ISSUED: { label: "Ready / in your van", cls: "bg-green-tint text-green-dark" },
  DENIED: { label: "Declined", cls: "bg-coral-tint text-coral" },
  CANCELLED: { label: "Cancelled", cls: "bg-neutral-tint text-ink-2" },
};

/** Cleaner: ask the office for supplies and follow each request. */
export default async function StaffSupplies() {
  const user = await requirePermission("inventory.request", { resource: "/staff/supplies" });
  const [items, mine] = await Promise.all([requestableItems(), mySupplyRequests(user.id)]);
  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="req-h"
        className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4"
      >
        <h2 id="req-h" className="font-display text-xl font-bold text-ink">
          Request supplies
        </h2>
        <SupplyRequestForm items={items} />
      </section>
      <section aria-labelledby="mine-h" className="flex flex-col gap-3">
        <h2 id="mine-h" className="font-display text-xl font-bold text-ink">
          My requests
        </h2>
        <ul className="flex flex-col gap-3">
          {mine.map((r) => (
            <li
              key={r.id}
              className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4"
              data-request={r.number}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">
                  SR-{r.number} · {at(r.createdAt)}
                </span>
                <span
                  className={cn(
                    "rounded-pill px-3 py-1 text-sm font-semibold",
                    STATUS[r.status]?.cls,
                  )}
                >
                  {STATUS[r.status]?.label}
                </span>
              </div>
              <ul className="text-[15px] text-ink-2">
                {r.lines.map((l) => (
                  <li key={l.id}>
                    {l.approvedQuantity ?? l.quantity} × {l.item.name}
                    {l.approvedQuantity !== null && l.approvedQuantity !== l.quantity
                      ? ` (asked ${l.quantity})`
                      : ""}
                  </li>
                ))}
              </ul>
              {r.decisionNote && <p className="text-sm text-ink-2">Office: {r.decisionNote}</p>}
              {r.status === "PENDING" && (
                <div>
                  <CancelRequestButton id={r.id} />
                </div>
              )}
            </li>
          ))}
          {!mine.length && <li className="text-[15px] text-ink-muted">No requests yet.</li>}
        </ul>
      </section>
    </div>
  );
}
