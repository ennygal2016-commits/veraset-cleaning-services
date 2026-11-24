import Link from "next/link";

import { cn } from "@/lib/utils";
import { RequestActions } from "@/components/admin/inventory/request-actions";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { listSupplyRequests } from "@/server/services/inventory/requests";

export const metadata = { title: "Supply requests" };
const at = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Waiting", cls: "bg-sun-tint text-sun-ink" },
  APPROVED: { label: "Approved, to issue", cls: "bg-blue-tint text-blue" },
  ISSUED: { label: "Issued", cls: "bg-green-tint text-green-dark" },
  DENIED: { label: "Denied", cls: "bg-coral-tint text-coral" },
  CANCELLED: { label: "Cancelled", cls: "bg-neutral-tint text-ink-2" },
};

/** Requests from the cleaner app: approve / deny, then issue from a stock location. */
export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const user = await requirePermission("inventory.view", { resource: "/admin/inventory/requests" });
  const view = (await searchParams).view === "all" ? "all" : "open";
  const [rows, shelves] = await Promise.all([
    listSupplyRequests(view),
    db.stockLocation.findMany({
      where: { active: true, type: { not: "VAN" } },
      orderBy: [{ type: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  const edit = can(user, "inventory.edit");
  const chip = (a: boolean) =>
    cn(
      "inline-flex min-h-11 items-center rounded-pill border px-4 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
      a
        ? "border-ink bg-ink text-on-ink"
        : "border-line-strong bg-surface text-ink hover:border-ink",
    );
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Request filter" className="flex gap-2">
        <Link
          href="/admin/inventory/requests"
          className={chip(view === "open")}
          aria-current={view === "open" ? "page" : undefined}
        >
          To do
        </Link>
        <Link
          href="/admin/inventory/requests?view=all"
          className={chip(view === "all")}
          aria-current={view === "all" ? "page" : undefined}
        >
          All
        </Link>
      </nav>
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
            data-request={r.number}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[15px]">
                <span className="font-display text-lg font-bold text-ink">SR-{r.number}</span> ·{" "}
                <Link href={`/admin/staff/${r.staff.id}`} className="font-semibold underline">
                  {r.staff.firstName} {r.staff.lastName}
                </Link>{" "}
                · {at(r.createdAt)}
              </p>
              <span
                className={cn(
                  "rounded-pill px-3 py-1 text-sm font-semibold",
                  STATUS[r.status]?.cls,
                )}
              >
                {STATUS[r.status]?.label ?? r.status}
              </span>
            </div>
            <ul className="flex flex-col gap-1 text-[15px]">
              {r.lines.map((l) => (
                <li key={l.id}>
                  {l.approvedQuantity !== null && l.approvedQuantity !== l.quantity ? (
                    <>
                      <s className="text-ink-muted">{l.quantity}</s> {l.approvedQuantity}
                    </>
                  ) : (
                    l.quantity
                  )}{" "}
                  ×{" "}
                  <Link href={`/admin/inventory/${l.item.id}`} className="underline">
                    {l.item.name}
                  </Link>{" "}
                  <span className="text-ink-muted">({l.item.unit})</span>
                </li>
              ))}
            </ul>
            {r.note && (
              <p className="rounded-xl bg-admin-ground px-3 py-2 text-[15px] text-ink-2">
                “{r.note}”
              </p>
            )}
            {r.decisionNote && <p className="text-sm text-ink-2">Office: {r.decisionNote}</p>}
            {edit && (
              <RequestActions
                request={{
                  id: r.id,
                  number: r.number,
                  status: r.status,
                  lines: r.lines.map((l) => ({
                    id: l.id,
                    name: l.item.name,
                    unit: l.item.unit,
                    quantity: l.quantity,
                    approvedQuantity: l.approvedQuantity,
                    shelf: Object.fromEntries(l.item.levels.map((x) => [x.locationId, x.quantity])),
                  })),
                }}
                locations={shelves}
              />
            )}
          </li>
        ))}
        {!rows.length && (
          <li className="rounded-card-admin border border-line bg-surface p-8 text-center text-ink-2">
            {view === "open" ? "No requests waiting." : "No requests yet."}
          </li>
        )}
      </ul>
    </div>
  );
}
