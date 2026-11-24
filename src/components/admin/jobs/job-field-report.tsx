import Link from "next/link";
import { AlertTriangle, Camera, Check, MapPin, Minus } from "lucide-react";

import { Card } from "@/components/admin/clients/card";
import { cn } from "@/lib/utils";
import type { JobFieldReport } from "@/server/services/jobs/field-report";

const stamp = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const KIND: Record<string, string> = {
  BEFORE: "Before",
  AFTER: "After",
  ISSUE: "Issue",
  DAMAGE: "Damage",
  INSPECTION: "Inspection",
  OTHER: "Task",
};

/** Checklist results, photos, check-ins, inspections and issues recorded in the staff app. */
export function JobFieldReportCards({ report }: { report: JobFieldReport }) {
  const r = report;
  return (
    <>
      <Card title={`Checklist · ${r.done}/${r.total}`}>
        {r.rooms.length ? (
          <div className="flex flex-col gap-4" data-testid="job-checklist">
            {r.rooms.map((room) => (
              <div key={room.room}>
                <h3 className="mb-1 text-sm font-bold text-ink-2">{room.room}</h3>
                <ul className="flex flex-col divide-y divide-line">
                  {room.tasks.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-start gap-2 py-1.5 text-[15px]"
                      data-task-status={t.status}
                    >
                      {t.status === "DONE" ? (
                        <Check
                          aria-label="Done"
                          className="mt-0.5 size-4 shrink-0 text-green"
                          strokeWidth={3}
                        />
                      ) : t.status === "PENDING" ? (
                        <span
                          aria-label="Not done"
                          className="mt-1 size-3.5 shrink-0 rounded border-2 border-line-strong"
                        />
                      ) : (
                        <Minus
                          aria-label={t.status.toLowerCase().replace("_", " ")}
                          className="mt-0.5 size-4 shrink-0 text-ink-muted"
                        />
                      )}
                      <span className="flex-1">
                        <span className={cn(t.status === "PENDING" ? "text-ink-2" : "text-ink")}>
                          {t.label}
                        </span>
                        {t.requiresPhoto && (
                          <span
                            className={cn(
                              "ml-2 inline-flex items-center gap-1 text-xs font-semibold",
                              t.photos ? "text-green-dark" : "text-coral",
                            )}
                          >
                            <Camera aria-hidden className="size-3.5" />
                            {t.photos || "photo missing"}
                          </span>
                        )}
                        {(t.by || t.assignedTo || t.note) && (
                          <span className="block text-xs text-ink-muted">
                            {[
                              t.by && t.completedAt && `${t.by} · ${stamp(t.completedAt)}`,
                              t.assignedTo && `assigned to ${t.assignedTo}`,
                              t.note,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-ink-muted">
            The checklist is created when a cleaner opens the visit in the app.
          </p>
        )}
      </Card>

      <Card title={`Photos · ${r.photos.length}`}>
        {r.photoSkipReason && (
          <p className="mb-3 rounded-xl bg-sun-tint p-3 text-sm text-sun-ink">
            Checked out without all required photos: {r.photoSkipReason}
          </p>
        )}
        {r.photos.length ? (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-testid="job-photos">
            {r.photos.map((p) => (
              <li key={p.id}>
                <a
                  href={p.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block focus-visible:outline-2 focus-visible:outline-green"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                  <img
                    src={p.url}
                    alt={`${KIND[p.kind] ?? p.kind} photo, ${stamp(p.at)}`}
                    className="aspect-square w-full rounded-lg object-cover"
                    loading="lazy"
                  />
                </a>
                <p className="mt-0.5 text-xs font-semibold text-ink-2">{KIND[p.kind] ?? p.kind}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">No photos yet.</p>
        )}
      </Card>

      {(r.time.length > 0 || r.inspections.length > 0 || r.incidents.length > 0) && (
        <Card title="On site">
          {r.time.length > 0 && (
            <ul className="flex flex-col gap-1.5 text-[15px]" aria-label="Check-ins">
              {r.time.map((t) => (
                <li key={t.id}>
                  <span className="font-semibold text-ink">{t.name}</span> · {stamp(t.clockInAt)}–
                  {t.clockOutAt ? stamp(t.clockOutAt) : "on site"}
                  {t.clockInDistanceM != null && (
                    <span
                      className={cn(
                        "ml-1 inline-flex items-center gap-0.5 text-sm",
                        t.geofenceReason ? "text-coral" : "text-ink-muted",
                      )}
                    >
                      <MapPin aria-hidden className="size-3.5" />
                      {t.clockInDistanceM} m
                    </span>
                  )}
                  {t.geofenceReason && (
                    <span className="block text-sm text-coral">
                      Outside the geofence: {t.geofenceReason}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {r.inspections.map((i) => (
            <p key={i.id} className="mt-2 text-[15px]">
              <span className="font-semibold">Inspection {i.score}%</span> · {i.by} ·{" "}
              {stamp(i.inspectedAt)}
              {i.notes ? ` · ${i.notes}` : ""}
            </p>
          ))}
          {r.incidents.map((i) => (
            <p key={i.id} className="mt-2 flex items-start gap-1.5 text-[15px] text-coral">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                {i.type.toLowerCase().replace("_", " ")} · {i.description}
                {i.ticket && (
                  <>
                    {" "}
                    ·{" "}
                    <Link
                      href={`/admin/support/${i.ticket.id}`}
                      className="font-semibold underline"
                    >
                      T-{i.ticket.number}
                    </Link>
                  </>
                )}
              </span>
            </p>
          ))}
        </Card>
      )}
    </>
  );
}
