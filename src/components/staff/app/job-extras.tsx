"use client";

import * as React from "react";
import { AlertTriangle, Camera, KeyRound, MessageSquare, Phone } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AppJob } from "@/lib/staff-offline/apply";
import { contactClientAction, revealAccessAction } from "@/server/actions/staff-app";

import { useStaffApp } from "./provider";
import { usePhotoCapture } from "./use-photo";

const textareaCls =
  "min-h-28 w-full rounded-input border border-line-strong bg-surface px-3 py-2 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green";
const ENTRY: Record<string, string> = {
  HOME: "Client will be home",
  KEY: "Key",
  LOCKBOX: "Lockbox",
  DOOR_CODE: "Door code",
  CONCIERGE: "Concierge",
  OTHER: "See notes",
};

/** Access codes: job day + on my way / checked in; each reveal is audited server-side. */
export function AccessCard({ job, isToday }: { job: AppJob; isToday: boolean }) {
  const [codes, setCodes] = React.useState<{
    accessCode: string | null;
    alarmCode: string | null;
    accessNotes: string | null;
  } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const unlocked = isToday && (job.status === "EN_ROUTE" || job.status === "IN_PROGRESS");
  const hint = !isToday
    ? "Available on the day of the visit."
    : unlocked
      ? null
      : "Tap “I'm on my way” or check in to see access details.";
  return (
    <section aria-labelledby="access-h" className="rounded-card border border-line bg-surface p-4">
      <h3 id="access-h" className="flex items-center gap-2 font-semibold text-ink">
        <KeyRound aria-hidden className="size-5 text-green" /> Getting in
      </h3>
      <p className="mt-1 text-[15px] text-ink-2">
        {ENTRY[job.entryMethod ?? ""] ?? "Ask the office"}
      </p>
      {job.hasAccessDetails && !codes && (
        <>
          <Button
            className="mt-3 w-full"
            variant="secondary"
            disabled={!unlocked || busy}
            onClick={async () => {
              if (!navigator.onLine) return void toast.error("Access details need a connection.");
              setBusy(true);
              const r = await revealAccessAction(job.id).catch(() => null);
              setBusy(false);
              if (!r) return void toast.error("Access details need a connection.");
              if (!r.ok) return void toast.error(r.error);
              setCodes(r);
            }}
          >
            {busy ? "Loading…" : "Show access details"}
          </Button>
          {hint && <p className="mt-2 text-sm text-ink-muted">{hint}</p>}
        </>
      )}
      {codes && (
        <dl className="mt-3 grid gap-2 rounded-xl bg-ground p-3" data-testid="access-codes">
          {codes.accessCode && (
            <div>
              <dt className="text-xs font-semibold text-ink-muted">Access code</dt>
              <dd className="font-mono text-xl font-bold tracking-wider text-ink">
                {codes.accessCode}
              </dd>
            </div>
          )}
          {codes.alarmCode && (
            <div>
              <dt className="text-xs font-semibold text-ink-muted">Alarm code</dt>
              <dd className="font-mono text-xl font-bold tracking-wider text-ink">
                {codes.alarmCode}
              </dd>
            </div>
          )}
          {codes.accessNotes && (
            <div>
              <dt className="text-xs font-semibold text-ink-muted">Notes</dt>
              <dd className="text-[15px] text-ink">{codes.accessNotes}</dd>
            </div>
          )}
          <p className="text-xs text-ink-muted">
            Shown once — this view was logged. Don’t write codes down.
          </p>
        </dl>
      )}
    </section>
  );
}

/** Masked contact: the call/text goes through the Brightnest number; neither side sees the other's number. */
export function ContactClient({ job }: { job: AppJob }) {
  const [open, setOpen] = React.useState(false);
  const [body, setBody] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const run = async (input: { mode: "call" } | { mode: "sms"; body: string }) => {
    if (!navigator.onLine)
      return void toast.error("You're offline — try again when you have signal.");
    setBusy(true);
    const r = await contactClientAction(job.id, input).catch(() => null);
    setBusy(false);
    if (!r) return void toast.error("You're offline — try again when you have signal.");
    if (!r.ok) return void toast.error(r.error);
    toast.success(r.message);
    setOpen(false);
    setBody("");
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button variant="secondary" disabled={busy} onClick={() => void run({ mode: "call" })}>
        <Phone aria-hidden /> Call client
      </Button>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <MessageSquare aria-hidden /> Text client
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Text {job.client}</DialogTitle>
            <DialogDescription>
              Sent from the Brightnest number with your first name. Your own number stays private.
            </DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink-2">
            Message
            <textarea
              className={textareaCls}
              maxLength={320}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy || !body.trim()} onClick={() => void run({ mode: "sms", body })}>
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const KINDS = [
  { value: "damage", label: "Damage", hint: "Something broke or was damaged" },
  { value: "no_access", label: "No access", hint: "Can't get in or nobody's home" },
  { value: "safety", label: "Safety", hint: "Hazard, aggressive pet, injury" },
] as const;

/** Report an issue → Incident + Ticket for the office (queued, works offline, photos optional). */
export function ReportIssue({ job }: { job: AppJob }) {
  const { enqueue } = useStaffApp();
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<(typeof KINDS)[number]["value"]>("damage");
  const [text, setText] = React.useState("");
  const [photoIds, setPhotoIds] = React.useState<{ id: string; url: string }[]>([]);
  const cam = usePhotoCapture(job.id, (id, _k, url) => setPhotoIds((p) => [...p, { id, url }]));
  return (
    <>
      <Button variant="secondary" className="w-full text-coral" onClick={() => setOpen(true)}>
        <AlertTriangle aria-hidden /> Report an issue
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report an issue</DialogTitle>
            <DialogDescription>
              The office is alerted right away (or as soon as you’re back online).
            </DialogDescription>
          </DialogHeader>
          {cam.input}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-ink-2">What happened?</legend>
            {KINDS.map((k) => (
              <label
                key={k.value}
                className="flex min-h-12 cursor-pointer items-center gap-3 rounded-input border border-line-strong px-3 has-[:checked]:border-green has-[:checked]:bg-green-tint has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-green"
              >
                <input
                  type="radio"
                  name="issue-kind"
                  className="size-5 accent-green"
                  checked={kind === k.value}
                  onChange={() => setKind(k.value)}
                />
                <span>
                  <span className="block font-semibold text-ink">{k.label}</span>
                  <span className="block text-xs text-ink-muted">{k.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink-2">
            Details
            <textarea
              className={textareaCls}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {photoIds.map((p) => (
              // eslint-disable-next-line @next/next/no-img-element -- local blob / short-lived signed URL
              <img
                key={p.id}
                src={p.url}
                alt="Issue photo"
                className="size-14 rounded-lg object-cover"
              />
            ))}
            <Button
              size="sm"
              variant="secondary"
              disabled={cam.busy}
              onClick={() => cam.take(kind === "damage" ? "DAMAGE" : "ISSUE")}
            >
              <Camera aria-hidden /> Add photo
            </Button>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={text.trim().length < 5}
              onClick={async () => {
                await enqueue("issue", job.id, {
                  kind,
                  description: text.trim(),
                  photoOpIds: photoIds.map((p) => p.id),
                });
                toast.success("Issue reported to the office");
                setOpen(false);
                setText("");
                setPhotoIds([]);
              }}
            >
              Send report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
