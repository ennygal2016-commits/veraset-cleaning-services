import Link from "next/link";
import { notFound } from "next/navigation";

import { IncidentForm } from "@/components/admin/quality/incident-form";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { INCIDENT_LABEL, incidentDetail } from "@/server/services/quality/incidents";

export const metadata = { title: "Incident" };
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(d);
const dollars = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2));

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("quality.view", { resource: "/admin/quality/incidents" });
  const i = await incidentDetail((await params).id);
  if (!i) notFound();
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section
        aria-labelledby="inc-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <h2 id="inc-h" className="font-display text-xl font-bold text-ink">
          {INCIDENT_LABEL[i.type]} · {day(i.occurredAt)}
        </h2>
        <p className="text-[15px] whitespace-pre-wrap text-ink">{i.description}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
          <dt className="text-ink-muted">Visit</dt>
          <dd>
            {i.job ? (
              <Link href={`/admin/jobs/${i.job.id}`} className="underline">
                J-{i.job.number} · {i.job.client.displayName}
              </Link>
            ) : (
              "—"
            )}
          </dd>
          <dt className="text-ink-muted">Address</dt>
          <dd>{i.property ? `${i.property.line1}, ${i.property.city}` : "—"}</dd>
          <dt className="text-ink-muted">Cleaner</dt>
          <dd>
            {i.staff ? (
              <Link href={`/admin/staff/${i.staff.id}`} className="underline">
                {i.staff.firstName} {i.staff.lastName}
              </Link>
            ) : (
              "—"
            )}
          </dd>
          <dt className="text-ink-muted">Ticket</dt>
          <dd>
            {i.ticket ? (
              <Link href={`/admin/support/${i.ticket.id}`} className="underline">
                T-{i.ticket.number} · {i.ticket.subject}
              </Link>
            ) : (
              "—"
            )}
          </dd>
          {i.resolvedAt && (
            <>
              <dt className="text-ink-muted">Resolved</dt>
              <dd>{day(i.resolvedAt)}</dd>
            </>
          )}
        </dl>
        {i.files.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Photos">
            {i.files.map((f) => (
              <li key={f.url}>
                <a
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block focus-visible:outline-2 focus-visible:outline-green"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- signed private URLs */}
                  <img src={f.url} alt={f.name} className="size-24 rounded-lg object-cover" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section
        aria-labelledby="upd-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <h2 id="upd-h" className="font-display text-lg font-bold text-ink">
          Claim and resolution
        </h2>
        {can(user, "quality.edit") ? (
          <IncidentForm
            id={i.id}
            values={{
              status: i.status,
              claimStatus: i.claimStatus,
              insurer: i.insurer ?? "",
              insuranceClaimNumber: i.insuranceClaimNumber ?? "",
              estimatedCost: dollars(i.estimatedCostCents),
              settledCost: dollars(i.settledCostCents),
              resolution: i.resolution ?? "",
            }}
          />
        ) : (
          <p className="text-ink-2">
            {i.status.toLowerCase()} · claim {i.claimStatus.toLowerCase().replace("_", " ")}
            {i.resolution ? ` · ${i.resolution}` : ""}
          </p>
        )}
      </section>
    </div>
  );
}
