"use client";

import * as React from "react";
import Link from "next/link";
import {
  Camera,
  ChevronLeft,
  Navigation,
  PawPrint,
  ParkingCircle,
  ShieldAlert,
  Sparkles,
  StickyNote,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { StatusChip } from "@/components/ui/status-chip";
import { directionsUrl, missingPhotos, type StaffToday } from "@/lib/staff-offline/apply";

import { CheckInButton, CheckOutButton, OnMyWayButton } from "./field-actions";
import { JobChecklist } from "./job-checklist";
import { AccessCard, ContactClient, ReportIssue } from "./job-extras";
import { SeedSnapshot, useStaffApp } from "./provider";
import { statusKey, useIsIos, windowLabel } from "./today-view";
import { usePhotoCapture } from "./use-photo";

type ServerPhoto = { id: string; kind: string; url: string };

function Notes({ notes }: { notes: StaffToday["jobs"][number]["notes"] }) {
  const rows = [
    { icon: StickyNote, label: "Client notes", text: notes.instructions },
    { icon: StickyNote, label: "From the office", text: notes.office },
    { icon: PawPrint, label: "Pets", text: notes.pets },
    { icon: ParkingCircle, label: "Parking", text: notes.parking },
    { icon: ShieldAlert, label: "Hazards", text: notes.hazards },
  ].filter((r) => r.text);
  if (!rows.length && !notes.focus.length) return null;
  return (
    <section aria-labelledby="notes-h" className="rounded-card border border-line bg-surface p-4">
      <h3 id="notes-h" className="sr-only">
        Notes
      </h3>
      <dl className="flex flex-col gap-3">
        {rows.map(({ icon: Icon, label, text }) => (
          <div key={label} className="relative pl-8">
            <dt className="text-xs font-bold tracking-wide text-ink-muted uppercase">
              <Icon aria-hidden className="absolute top-0.5 left-0 size-5 text-green" />
              {label}
            </dt>
            <dd className="text-[15px] whitespace-pre-line text-ink">{text}</dd>
          </div>
        ))}
      </dl>
      {notes.focus.length > 0 && (
        <div className="mt-3 rounded-xl bg-sun-tint p-3">
          <p className="flex items-center gap-2 text-sm font-bold text-sun-ink">
            <Sparkles aria-hidden className="size-4" /> Focus areas
          </p>
          <ul className="mt-1 flex flex-col gap-1 text-[15px] text-ink">
            {notes.focus.map((f) => (
              <li key={f.room}>
                <strong>{f.room}:</strong> {f.note}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function JobView({
  initial,
  jobId,
  serverPhotos,
}: {
  initial: StaffToday;
  jobId: string;
  serverPhotos: ServerPhoto[];
}) {
  const { today } = useStaffApp();
  const t = today ?? initial;
  const job = t.jobs.find((j) => j.id === jobId);
  const ios = useIsIos();
  const [local, setLocal] = React.useState<{ id: string; kind: string; url: string }[]>([]);
  const cam = usePhotoCapture(jobId, (id, kind, url) => setLocal((l) => [...l, { id, kind, url }]));
  if (!job)
    return (
      <p className="text-ink-2">
        This visit isn’t on today’s list any more.{" "}
        <Link href="/staff" className="font-semibold text-green underline">
          Back to Today
        </Link>
      </p>
    );
  const isToday =
    t.today === new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  const missing = missingPhotos(job);
  const thumbs = (kind: string) => [
    ...serverPhotos.filter((p) => p.kind === kind),
    ...local.filter((p) => p.kind === kind),
  ];
  const working = job.checkedIn;

  return (
    <div className="flex flex-col gap-4">
      <SeedSnapshot data={initial} />
      {cam.input}
      <Link
        href="/staff"
        className="-mb-2 inline-flex min-h-11 items-center gap-1 self-start font-semibold text-green"
      >
        <ChevronLeft aria-hidden className="size-5" /> Today
      </Link>
      <header className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink-muted">
              {windowLabel(job)} · J-{job.number}
            </p>
            <h2 className="font-display text-2xl font-bold text-ink">{job.client}</h2>
            <p className="text-[15px] text-ink-2">
              {job.service} · {job.address}
            </p>
          </div>
          <StatusChip kind="job" status={statusKey(job.status)} />
        </div>
        {job.crew.length > 1 && (
          <p className="text-sm text-ink-2">
            Crew: {job.crew.map((c) => `${c.name}${c.lead ? " (lead)" : ""}`).join(", ")}
          </p>
        )}
      </header>

      <div className="flex flex-col gap-2">
        <OnMyWayButton job={job} className="w-full" />
        <CheckInButton job={job} radius={t.geofenceRadius} />
        <Button asChild variant="secondary" size="lg">
          <a href={directionsUrl(job, ios)} target="_blank" rel="noopener noreferrer">
            <Navigation aria-hidden /> Directions
          </a>
        </Button>
      </div>
      {isToday && <ContactClient job={job} />}
      <Notes notes={job.notes} />
      <AccessCard job={job} isToday={isToday} />

      <section
        aria-labelledby="photos-h"
        className="rounded-card border border-line bg-surface p-4"
      >
        <h3 id="photos-h" className="font-display text-lg font-bold text-ink">
          Photos
        </h3>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {(["BEFORE", "AFTER"] as const).map((kind) => {
            const n = kind === "BEFORE" ? job.photos.before : job.photos.after;
            return (
              <div key={kind} className="flex flex-col gap-2">
                <p className="text-sm font-semibold text-ink-2">
                  {kind === "BEFORE" ? "Before" : "After"}{" "}
                  <span className={n ? "text-green-dark" : "text-coral"}>({n || "required"})</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {thumbs(kind)
                    .slice(-4)
                    .map((p) => (
                      // eslint-disable-next-line @next/next/no-img-element -- local blob / short-lived signed URL
                      <img
                        key={p.id}
                        src={p.url}
                        alt={`${kind === "BEFORE" ? "Before" : "After"} photo`}
                        className="size-12 rounded-lg object-cover"
                      />
                    ))}
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!working || cam.busy}
                  onClick={() => cam.take(kind)}
                >
                  <Camera aria-hidden /> {kind === "BEFORE" ? "Before" : "After"}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      <JobChecklist
        job={job}
        meStaffId={t.me.staffId}
        enabled={working}
        onPhoto={(taskId) => cam.take("OTHER", taskId)}
      />

      {working && missing.length > 0 && (
        <p className="rounded-xl bg-sun-tint p-3 text-sm text-sun-ink">
          Before you check out: {missing.join(", ")}.
        </p>
      )}
      <CheckOutButton job={job} />
      <ReportIssue job={job} />
    </div>
  );
}
