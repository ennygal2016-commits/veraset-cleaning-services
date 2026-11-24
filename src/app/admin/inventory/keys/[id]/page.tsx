import Link from "next/link";
import { notFound } from "next/navigation";

import { heldFor, keyOverdue } from "@/lib/inventory";
import { cn } from "@/lib/utils";
import { KeyActions } from "@/components/admin/inventory/key-actions";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { keyDetail } from "@/server/services/inventory/keys";
import { inventoryOptions } from "@/server/services/inventory/options";

export const metadata = { title: "Key" };
const at = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const TYPE: Record<string, string> = {
  RECEIVED_FROM_CLIENT: "Received from client",
  CHECK_OUT: "Signed out",
  CHECK_IN: "Signed in",
  RETURNED_TO_CLIENT: "Returned to client",
  REPORTED_LOST: "Reported lost",
};
const STATUS: Record<string, string> = {
  IN_OFFICE: "In the office",
  CHECKED_OUT: "Signed out",
  RETURNED_TO_CLIENT: "Returned to client",
  LOST: "Lost",
};

/** One key: status, holder, actions, and the full sign-out / sign-in history with signatures. */
export default async function KeyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("inventory.view", { resource: "/admin/inventory/keys" });
  const k = await keyDetail((await params).id);
  if (!k) notFound();
  const now = new Date();
  const edit = can(user, "inventory.edit");
  const [opts, jobs] = await Promise.all([
    edit ? inventoryOptions() : null,
    db.job.findMany({
      where: {
        propertyId: k.propertyId,
        deletedAt: null,
        status: { in: ["CONFIRMED", "SCHEDULED", "EN_ROUTE"] },
        windowStart: { gte: new Date(now.getTime() - 86_400_000) },
      },
      orderBy: { windowStart: "asc" },
      take: 10,
      select: { id: true, number: true, windowStart: true },
    }),
  ]);
  const late = keyOverdue(k.checkedOutAt, now);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <section
        aria-labelledby="key-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <h2 id="key-h" className="font-display text-2xl font-bold text-ink">
          {k.tag}
        </h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
          <dt className="text-ink-muted">Client</dt>
          <dd>
            <Link href={`/admin/clients/${k.client.id}/properties`} className="underline">
              {k.client.displayName}
            </Link>
          </dd>
          <dt className="text-ink-muted">Property</dt>
          <dd>
            {k.property.line1}, {k.property.city}
          </dd>
          <dt className="text-ink-muted">What</dt>
          <dd>{k.description ?? "—"}</dd>
          <dt className="text-ink-muted">Status</dt>
          <dd
            className={cn("font-semibold", (late || k.status === "LOST") && "text-coral")}
            data-testid="key-status"
          >
            {STATUS[k.status]}
            {k.checkedOutAt ? ` · ${heldFor(k.checkedOutAt, now)}${late ? " (overdue)" : ""}` : ""}
          </dd>
          <dt className="text-ink-muted">Holder</dt>
          <dd>
            {k.holder ? (
              <Link href={`/admin/staff/${k.holder.id}`} className="underline">
                {k.holder.firstName} {k.holder.lastName}
              </Link>
            ) : (
              "—"
            )}
          </dd>
        </dl>
        {edit && opts && (
          <KeyActions
            keyId={k.id}
            tag={k.tag}
            status={k.status}
            holder={k.holder ? `${k.holder.firstName} ${k.holder.lastName}` : null}
            staff={opts.staff}
            jobs={jobs.map((j) => ({ id: j.id, name: `J-${j.number} · ${at(j.windowStart)}` }))}
          />
        )}
      </section>
      <section
        aria-labelledby="hist-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <h2 id="hist-h" className="font-display text-lg font-bold text-ink">
          History
        </h2>
        <ol className="flex flex-col divide-y divide-line" data-testid="key-history">
          {k.movements.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-start justify-between gap-3 py-3 text-[15px]"
              data-movement={m.type}
            >
              <span className="min-w-0">
                <span className="font-semibold">{TYPE[m.type]}</span>
                {m.staff ? ` · ${m.staff.firstName} ${m.staff.lastName}` : ""}
                {m.job ? (
                  <>
                    {" "}
                    ·{" "}
                    <Link href={`/admin/jobs/${m.job.id}`} className="underline">
                      J-{m.job.number}
                    </Link>
                  </>
                ) : null}
                <span className="block text-sm text-ink-2">
                  {at(m.occurredAt)}
                  {m.recordedBy ? ` · recorded by ${m.recordedBy}` : ""}
                </span>
                {m.note && <span className="block text-sm text-ink-2">{m.note}</span>}
                {m.signedName && (
                  <span className="block text-sm text-ink-2">Signed by {m.signedName}</span>
                )}
              </span>
              {m.signatureUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- signed private URL
                <img
                  src={m.signatureUrl}
                  alt={`Signature of ${m.signedName ?? "the signer"}`}
                  className="h-12 w-36 rounded border border-line bg-surface object-contain"
                />
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
