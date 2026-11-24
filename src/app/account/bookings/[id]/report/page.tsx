import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, MinusCircle, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import { fmtDate, PortalCard } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getJobReport } from "@/server/services/portal/reports";
import { requirePortal } from "@/server/services/portal/scope";

export const metadata = { title: "Job report" };

const time = (d: Date | null) => (d ? fmtDate(d, { hour: "numeric", minute: "2-digit" }) : "–");
const duration = (m: number | null) =>
  m == null ? "Not recorded" : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;

/** Before/after photos (signed URLs), checklist by room, skipped items with cleaner notes, time on site. */
export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const scope = await requirePortal();
  const r = await getJobReport(scope, (await params).id);
  if (!r) notFound();
  const { job } = r;
  const before = r.photos.filter((p) => p.kind === "BEFORE");
  const after = r.photos.filter((p) => p.kind === "AFTER");
  const pct = r.completion.total ? Math.round((r.completion.done / r.completion.total) * 100) : 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[
          { label: "Bookings", href: "/account/bookings" },
          { label: `J-${job.number}`, href: `/account/bookings/${job.id}` },
          { label: "Report" },
        ]}
        title="Job report"
        description={`${job.service.name} · ${fmtDate(job.windowStart, { weekday: "long", month: "long", day: "numeric" })} · ${job.property.label ?? job.property.line1}`}
        actions={
          job.rating ? undefined : (
            <Button asChild>
              <Link href={`/account/bookings/${job.id}#rate`}>Rate this clean</Link>
            </Button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat
          label="Checklist"
          value={`${pct}%`}
          hint={`${r.completion.done} of ${r.completion.total} items`}
        />
        <Stat
          label="Time on site"
          value={duration(r.minutesOnSite)}
          hint={`${time(r.arrived)} – ${time(r.left)}`}
          icon={<Clock aria-hidden className="size-5 text-green" />}
        />
        <Stat
          label="Your team"
          value={r.team.join(" & ") || "–"}
          hint={`${r.photos.length} photos`}
        />
      </div>

      {r.photos.length > 0 && (
        <PortalCard title="Before & after">
          <div className="grid gap-6 md:grid-cols-2">
            {[
              ["Before", before],
              ["After", after],
            ].map(([label, list]) => (
              <figure key={label as string}>
                <figcaption className="mb-2 text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
                  {label as string}
                </figcaption>
                <ul className="grid grid-cols-2 gap-2">
                  {(list as typeof before).map((p) => (
                    <li key={p.id}>
                      <a
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block overflow-hidden rounded-option border border-line"
                      >
                        {/* Signed, short-lived private URLs: next/image can't cache them. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={p.url}
                          alt={`${label} photo${p.room ? ` — ${p.room}` : ""}${p.caption ? `: ${p.caption}` : ""}`}
                          className="aspect-[4/3] w-full object-cover"
                          loading="lazy"
                        />
                      </a>
                      {(p.room || p.caption) && (
                        <p className="mt-1 text-sm text-ink-2">
                          {[p.room, p.caption].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </li>
                  ))}
                  {(list as typeof before).length === 0 && (
                    <li className="col-span-2 text-ink-2">
                      No {String(label).toLowerCase()} photos.
                    </li>
                  )}
                </ul>
              </figure>
            ))}
          </div>
        </PortalCard>
      )}

      {r.skipped.length > 0 && (
        <PortalCard title="Skipped items">
          <ul className="flex flex-col gap-3">
            {r.skipped.map((s, i) => (
              <li key={i} className="rounded-option bg-sun-tint px-4 py-3">
                <p className="font-semibold text-ink">
                  {s.room}: {s.label}
                </p>
                <p className="text-sun-ink">
                  {s.note ? `Cleaner note: ${s.note}` : "No note left."}
                </p>
              </li>
            ))}
          </ul>
        </PortalCard>
      )}

      <PortalCard title="Checklist by room">
        <div className="grid gap-6 md:grid-cols-2">
          {r.rooms.map((room) => (
            <section key={room.room} aria-label={room.room}>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-semibold text-ink">{room.room}</h3>
                <span className="text-sm text-ink-muted">
                  {room.done}/{room.total}
                </span>
              </div>
              <div className="mb-3 h-1.5 rounded-pill bg-line" aria-hidden>
                <div
                  className="h-full rounded-pill bg-green"
                  style={{ width: `${room.total ? (room.done / room.total) * 100 : 0}%` }}
                />
              </div>
              <ul className="flex flex-col gap-1.5 text-[15px]">
                {room.items.map((it, i) => (
                  <li
                    key={i}
                    className={cn("flex items-start gap-2", it.status !== "DONE" && "text-ink-2")}
                  >
                    {it.status === "DONE" ? (
                      <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-green" />
                    ) : it.status === "SKIPPED" ? (
                      <XCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-coral" />
                    ) : (
                      <MinusCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-muted" />
                    )}
                    <span>
                      {it.label}
                      <span className="sr-only">
                        {" "}
                        —{" "}
                        {it.status === "DONE"
                          ? "done"
                          : it.status === "SKIPPED"
                            ? "skipped"
                            : "not done"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {r.rooms.length === 0 && (
            <p className="text-ink-2">No checklist was recorded for this visit.</p>
          )}
        </div>
      </PortalCard>
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">
        {icon}
        {label}
      </p>
      <p className="mt-2 font-display text-2xl font-bold text-ink">{value}</p>
      <p className="text-sm text-ink-2">{hint}</p>
    </div>
  );
}
