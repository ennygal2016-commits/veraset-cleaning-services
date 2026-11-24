"use client";

import * as React from "react";
import { BellRing, Check, Trash2, Upload } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  addPayRuleAction,
  addStaffNoteAction,
  deleteDocumentAction,
  sendRemindersAction,
  setAvailabilityAction,
  startOffboardingAction,
  toggleChecklistAction,
  uploadDocumentAction,
  verifyDocumentAction,
} from "@/server/actions/staff";

import { lbl, sel, useRun } from "./profile-forms";

const DOC_TYPES = [
  ["POLICE_CHECK", "Police check"],
  ["WHMIS", "WHMIS"],
  ["CONTRACT", "Contract"],
  ["INSURANCE", "Insurance"],
  ["DRIVERS_LICENCE", "Driver's licence"],
  ["OTHER", "Other"],
] as const;

export function DocumentUpload({ staffId }: { staffId: string }) {
  const { run, pending } = useRun();
  const form = React.useRef<HTMLFormElement>(null);
  return (
    <form
      ref={form}
      className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[160px_1fr_150px_150px_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(
          () => uploadDocumentAction(staffId, fd),
          "Document added",
          () => form.current?.reset(),
        );
      }}
    >
      <label className={lbl}>
        Type
        <select name="type" className={sel} defaultValue="POLICE_CHECK">
          {DOC_TYPES.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className={lbl}>
        Name
        <input name="name" className={sel} required placeholder="e.g. Vulnerable sector check" />
      </label>
      <label className={lbl}>
        Issued
        <input type="date" name="issuedOn" className={sel} />
      </label>
      <label className={lbl}>
        Expires
        <input type="date" name="expiresOn" className={sel} />
      </label>
      <label className={lbl}>
        File (PDF/image)
        <input
          type="file"
          name="file"
          accept=".pdf,.png,.jpg,.jpeg,.webp,.docx"
          className="min-h-11 text-sm file:mr-2 file:min-h-10 file:rounded-pill file:border-0 file:bg-neutral-tint file:px-3 file:font-semibold"
        />
      </label>
      <Button type="submit" size="sm" className="self-end" disabled={pending}>
        <Upload aria-hidden /> Add
      </Button>
    </form>
  );
}

export function DocumentRowActions({
  staffId,
  docId,
  verified,
  expiring,
}: {
  staffId: string;
  docId: string;
  verified: boolean;
  expiring: boolean;
}) {
  const { run, pending } = useRun();
  return (
    <span className="flex flex-wrap gap-1">
      {expiring && (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            run(async () => ({ ...(await sendRemindersAction([docId])) }), "Reminder sent")
          }
        >
          <BellRing aria-hidden /> Remind
        </Button>
      )}
      {!verified && (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run(() => verifyDocumentAction(staffId, docId), "Marked verified")}
        >
          <Check aria-hidden /> Verify
        </Button>
      )}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Delete document"
        disabled={pending}
        onClick={() =>
          window.confirm("Delete this document?") &&
          run(() => deleteDocumentAction(staffId, docId), "Document deleted")
        }
      >
        <Trash2 />
      </Button>
    </span>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const toTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Weekly availability: one block per day (on/off, start, end). */
export function AvailabilityEditor({
  staffId,
  initial,
  canEdit,
}: {
  staffId: string;
  initial: { dayOfWeek: number; startMinute: number; endMinute: number }[];
  canEdit: boolean;
}) {
  const { run, pending } = useRun();
  const [days, setDays] = React.useState(() =>
    DAYS.map((_, d) => {
      const b = initial.find((x) => x.dayOfWeek === d);
      return {
        on: Boolean(b),
        start: toTime(b?.startMinute ?? 480),
        end: toTime(b?.endMinute ?? 1020),
      };
    }),
  );
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            setAvailabilityAction(
              staffId,
              days.flatMap((d, i) =>
                d.on
                  ? [{ dayOfWeek: i, startMinute: toMin(d.start), endMinute: toMin(d.end) }]
                  : [],
              ),
            ),
          "Availability saved",
        );
      }}
    >
      <div className="grid gap-2">
        {days.map((d, i) => (
          <div
            key={i}
            className={cn(
              "grid grid-cols-[80px_1fr_1fr] items-center gap-2 rounded-xl border p-2",
              d.on ? "border-green bg-green-tint/40" : "border-line",
            )}
            data-day={i}
          >
            <label className="flex min-h-11 items-center gap-2 text-[15px] font-semibold">
              <input
                type="checkbox"
                className="size-5 accent-green"
                checked={d.on}
                disabled={!canEdit}
                onChange={(e) =>
                  setDays((s) => s.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)))
                }
              />
              {DAYS[i]}
            </label>
            <label className="sr-only" htmlFor={`a-s-${i}`}>
              {DAYS[i]} start
            </label>
            <input
              id={`a-s-${i}`}
              type="time"
              step={900}
              className={sel}
              value={d.start}
              disabled={!canEdit || !d.on}
              onChange={(e) =>
                setDays((s) => s.map((x, k) => (k === i ? { ...x, start: e.target.value } : x)))
              }
            />
            <label className="sr-only" htmlFor={`a-e-${i}`}>
              {DAYS[i]} end
            </label>
            <input
              id={`a-e-${i}`}
              type="time"
              step={900}
              className={sel}
              value={d.end}
              disabled={!canEdit || !d.on}
              onChange={(e) =>
                setDays((s) => s.map((x, k) => (k === i ? { ...x, end: e.target.value } : x)))
              }
            />
          </div>
        ))}
      </div>
      {canEdit && (
        <Button type="submit" size="sm" className="self-start" disabled={pending}>
          Save availability
        </Button>
      )}
    </form>
  );
}

export function PayRuleForm({ staffId }: { staffId: string }) {
  const { run, pending } = useRun();
  const [v, setV] = React.useState({
    name: "",
    type: "HOURLY" as "HOURLY" | "PER_JOB" | "PERCENT_OF_JOB",
    rate: "",
    paidTravel: true,
    mileageRate: "0.55",
    effectiveFrom: new Date().toISOString().slice(0, 10),
  });
  return (
    <form
      className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            addPayRuleAction(staffId, {
              ...v,
              rate: Number(v.rate),
              mileageRate: Number(v.mileageRate),
            }),
          "Pay rule added",
        );
      }}
    >
      <label className={lbl}>
        Name
        <input
          className={sel}
          value={v.name}
          onChange={(e) => setV({ ...v, name: e.target.value })}
          placeholder="e.g. Senior cleaner hourly"
        />
      </label>
      <label className={lbl}>
        Type
        <select
          className={sel}
          value={v.type}
          onChange={(e) => setV({ ...v, type: e.target.value as "HOURLY" })}
        >
          <option value="HOURLY">Hourly</option>
          <option value="PER_JOB">Per job</option>
          <option value="PERCENT_OF_JOB">% of job</option>
        </select>
      </label>
      <label className={lbl}>
        {v.type === "HOURLY" ? "Rate ($/h)" : v.type === "PER_JOB" ? "Per job ($)" : "Percent (%)"}
        <input
          inputMode="decimal"
          className={sel}
          value={v.rate}
          onChange={(e) => setV({ ...v, rate: e.target.value })}
        />
      </label>
      <label className={lbl}>
        Mileage ($/km)
        <input
          inputMode="decimal"
          className={sel}
          value={v.mileageRate}
          onChange={(e) => setV({ ...v, mileageRate: e.target.value })}
        />
      </label>
      <label className={lbl}>
        Effective from
        <input
          type="date"
          className={sel}
          value={v.effectiveFrom}
          onChange={(e) => setV({ ...v, effectiveFrom: e.target.value })}
        />
      </label>
      <label className="flex min-h-11 items-center gap-2 self-end text-[15px]">
        <input
          type="checkbox"
          className="size-5 accent-green"
          checked={v.paidTravel}
          onChange={(e) => setV({ ...v, paidTravel: e.target.checked })}
        />{" "}
        Pay travel time
      </label>
      <Button
        type="submit"
        size="sm"
        className="self-start"
        disabled={pending || !v.name || !v.rate}
      >
        Add pay rule
      </Button>
    </form>
  );
}

export function ChecklistItem({
  staffId,
  item,
  canEdit,
}: {
  staffId: string;
  item: { id: string; label: string; done: boolean; when: string | null };
  canEdit: boolean;
}) {
  const { run, pending } = useRun();
  return (
    <label
      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 hover:bg-admin-ground"
      data-check={item.id}
    >
      <input
        type="checkbox"
        className="size-5 accent-green"
        checked={item.done}
        disabled={!canEdit || pending}
        onChange={(e) =>
          run(
            () => toggleChecklistAction(staffId, item.id, e.target.checked),
            e.target.checked ? "Done" : "Reopened",
          )
        }
      />
      <span className={cn("text-[15px]", item.done && "text-ink-muted line-through")}>
        {item.label}
      </span>
      {item.when && <span className="ml-auto text-xs text-ink-muted">{item.when}</span>}
    </label>
  );
}

export function OffboardForm({ staffId }: { staffId: string }) {
  const { run, pending } = useRun();
  const [v, setV] = React.useState({ lastDay: new Date().toISOString().slice(0, 10), reason: "" });
  return (
    <form
      className="grid gap-2 sm:grid-cols-[180px_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => startOffboardingAction(staffId, v.lastDay, v.reason), "Offboarding started");
      }}
    >
      <label className={lbl}>
        Last day
        <input
          type="date"
          className={sel}
          value={v.lastDay}
          onChange={(e) => setV({ ...v, lastDay: e.target.value })}
        />
      </label>
      <label className={lbl}>
        Reason
        <input
          className={sel}
          value={v.reason}
          onChange={(e) => setV({ ...v, reason: e.target.value })}
        />
      </label>
      <Button
        type="submit"
        size="sm"
        variant="destructive"
        className="self-end"
        disabled={pending || v.reason.trim().length < 3}
      >
        Start offboarding
      </Button>
    </form>
  );
}

export function StaffNoteForm({ staffId }: { staffId: string }) {
  const { run, pending } = useRun();
  const [kind, setKind] = React.useState<"NOTE" | "WARNING" | "COMMENDATION">("COMMENDATION");
  const [body, setBody] = React.useState("");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addStaffNoteAction(staffId, kind, body),
          "Added to the log",
          () => setBody(""),
        );
      }}
    >
      <label className={lbl}>
        Type
        <select className={sel} value={kind} onChange={(e) => setKind(e.target.value as "NOTE")}>
          <option value="COMMENDATION">Commendation</option>
          <option value="WARNING">Warning</option>
          <option value="NOTE">Note</option>
        </select>
      </label>
      <label className={lbl}>
        Details
        <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <Button
        type="submit"
        size="sm"
        className="self-start"
        disabled={pending || body.trim().length < 3}
      >
        Add to log
      </Button>
    </form>
  );
}
