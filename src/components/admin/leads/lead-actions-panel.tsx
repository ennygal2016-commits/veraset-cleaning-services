"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, FileText, ListTodo, Mail, Phone } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { LeadTemplate } from "@/server/services/crm/lead-messages";
import {
  addTaskAction,
  bookWalkthroughAction,
  createQuoteAction,
  logActivityAction,
  sendLeadMessageAction,
} from "@/server/actions/crm";

import { nativeSelectClass as sel } from "./native-select";

type Lead = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string;
  pipeline: string;
  ownerId: string | null;
};
type Result = { ok: boolean; error?: string; fieldErrors?: Record<string, string> };

const TABS = [
  { key: "call", label: "Log call", icon: Phone },
  { key: "message", label: "Email / SMS", icon: Mail },
  { key: "task", label: "Task", icon: ListTodo },
  { key: "walkthrough", label: "Walkthrough", icon: CalendarDays },
  { key: "quote", label: "Quote", icon: FileText },
] as const;
type Tab = (typeof TABS)[number]["key"];

function Field({
  label,
  error,
  children,
  className,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-col gap-1 text-sm font-semibold text-ink-2", className)}>
      {label}
      {children}
      {error && <span className="text-sm font-medium text-coral">{error}</span>}
    </label>
  );
}

/** Runs an action, toasts the outcome, refreshes the drawer, and exposes field errors. */
function useSubmit(success: string, onDone?: () => void) {
  const router = useRouter();
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [pending, start] = React.useTransition();
  const run = (fn: () => Promise<Result>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error ?? "Something went wrong.");
        return;
      }
      setErrors({});
      toast.success(success);
      onDone?.();
      router.refresh();
    });
  return { errors, pending, run };
}

const torontoNow = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return parts;
};

export function LeadActionsPanel({
  lead,
  templates,
  assignees,
  quoteTemplates,
}: {
  lead: Lead;
  templates: LeadTemplate[];
  assignees: { id: string; name: string | null }[];
  quoteTemplates: { id: string; name: string }[];
}) {
  const tabs = TABS.filter(
    (t) => lead.pipeline === "SALES" || (t.key !== "quote" && t.key !== "walkthrough"),
  );
  const [tab, setTab] = React.useState<Tab>("call");
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Lead actions" className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            id={`tab-${t.key}`}
            aria-controls={`panel-${t.key}`}
            aria-selected={tab === t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-pill border px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green",
              tab === t.key
                ? "border-ink bg-ink text-on-ink"
                : "border-line-strong bg-surface text-ink hover:border-ink",
            )}
          >
            <t.icon aria-hidden className="size-4" /> {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "call" && <CallForm leadId={lead.id} />}
        {tab === "message" && <MessageForm lead={lead} templates={templates} />}
        {tab === "task" && (
          <TaskForm leadId={lead.id} assignees={assignees} ownerId={lead.ownerId} />
        )}
        {tab === "walkthrough" && <WalkthroughForm lead={lead} assignees={assignees} />}
        {tab === "quote" && <QuoteStart leadId={lead.id} templates={quoteTemplates} />}
      </div>
    </div>
  );
}

function CallForm({ leadId }: { leadId: string }) {
  const [type, setType] = React.useState<"CALL" | "NOTE">("CALL");
  const [outcome, setOutcome] = React.useState("connected");
  const [body, setBody] = React.useState("");
  const { errors, pending, run } = useSubmit(type === "CALL" ? "Call logged" : "Note added", () =>
    setBody(""),
  );
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          logActivityAction(leadId, {
            type,
            body,
            outcome: type === "CALL" ? (outcome as "connected") : undefined,
          }),
        );
      }}
    >
      <Field label="Type">
        <select className={sel} value={type} onChange={(e) => setType(e.target.value as "CALL")}>
          <option value="CALL">Call</option>
          <option value="NOTE">Note</option>
        </select>
      </Field>
      {type === "CALL" && (
        <Field label="Outcome">
          <select className={sel} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="connected">Connected</option>
            <option value="voicemail">Left voicemail</option>
            <option value="no_answer">No answer</option>
            <option value="wrong_number">Wrong number</option>
          </select>
        </Field>
      )}
      <Field
        label={type === "CALL" ? "Call notes" : "Note"}
        error={errors.body}
        className="sm:col-span-2"
      >
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} />
      </Field>
      <Button type="submit" size="sm" disabled={pending} className="self-start">
        {pending ? "Saving…" : type === "CALL" ? "Log call" : "Add note"}
      </Button>
    </form>
  );
}

function MessageForm({ lead, templates }: { lead: Lead; templates: LeadTemplate[] }) {
  const [channel, setChannel] = React.useState<"EMAIL" | "SMS">(lead.email ? "EMAIL" : "SMS");
  const forChannel = templates.filter((t) => t.channel === channel);
  const [templateId, setTemplateId] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");
  const { errors, pending, run } = useSubmit(
    channel === "EMAIL" ? "Email sent" : "Text sent",
    () => {
      setBody("");
      setSubject("");
      setTemplateId("");
    },
  );
  const pick = (id: string) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) {
      setSubject(t.subject);
      setBody(t.body);
    }
  };
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          sendLeadMessageAction(
            lead.id,
            channel === "EMAIL"
              ? { channel, subject, body, templateId: templateId || undefined }
              : { channel, body, templateId: templateId || undefined },
          ),
        );
      }}
    >
      <Field label="Channel">
        <select
          className={sel}
          value={channel}
          onChange={(e) => {
            setChannel(e.target.value as "EMAIL");
            setTemplateId("");
          }}
        >
          <option value="EMAIL" disabled={!lead.email}>
            Email{lead.email ? ` (${lead.email})` : " (no address)"}
          </option>
          <option value="SMS" disabled={!lead.phone}>
            SMS{lead.phone ? ` (${lead.phone})` : " (no number)"}
          </option>
        </select>
      </Field>
      <Field label="Template">
        <select className={sel} value={templateId} onChange={(e) => pick(e.target.value)}>
          <option value="">Blank message</option>
          {forChannel.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      {channel === "EMAIL" && (
        <Field label="Subject" error={errors.subject} className="sm:col-span-2">
          <input className={sel} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
      )}
      <Field label="Message" error={errors.body} className="sm:col-span-2">
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={channel === "EMAIL" ? 7 : 3}
        />
      </Field>
      {channel === "SMS" && (
        <p className="text-xs text-ink-muted sm:col-span-2">{body.length} / 480 characters</p>
      )}
      <Button type="submit" size="sm" disabled={pending} className="self-start">
        {pending ? "Sending…" : channel === "EMAIL" ? "Send email" : "Send text"}
      </Button>
    </form>
  );
}

function TaskForm({
  leadId,
  assignees,
  ownerId,
}: {
  leadId: string;
  assignees: { id: string; name: string | null }[];
  ownerId: string | null;
}) {
  const [title, setTitle] = React.useState("Call back");
  const [date, setDate] = React.useState(torontoNow());
  const [time, setTime] = React.useState("10:00");
  const [remind, setRemind] = React.useState("60");
  const [assigneeId, setAssignee] = React.useState(ownerId ?? "");
  const { errors, pending, run } = useSubmit("Task added", () => setTitle(""));
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        // The browser's offset is fine for a due time typed by the office in Toronto.
        const dueAt = new Date(`${date}T${time}:00`).toISOString();
        run(() =>
          addTaskAction(leadId, {
            title,
            dueAt,
            remindMinutesBefore: Number(remind),
            assigneeId: assigneeId || undefined,
          }),
        );
      }}
    >
      <Field label="Task" error={errors.title} className="sm:col-span-2">
        <input className={sel} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Due date" error={errors.dueAt}>
        <input type="date" className={sel} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Time">
        <input type="time" className={sel} value={time} onChange={(e) => setTime(e.target.value)} />
      </Field>
      <Field label="Reminder">
        <select className={sel} value={remind} onChange={(e) => setRemind(e.target.value)}>
          <option value="-1">No reminder</option>
          <option value="0">At the due time</option>
          <option value="15">15 min before</option>
          <option value="60">1 hour before</option>
          <option value="1440">1 day before</option>
        </select>
      </Field>
      <Field label="Assign to">
        <select className={sel} value={assigneeId} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Lead owner (or me)</option>
          {assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name ?? "Unnamed"}
            </option>
          ))}
        </select>
      </Field>
      <Button type="submit" size="sm" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Add task"}
      </Button>
    </form>
  );
}

function WalkthroughForm({
  lead,
  assignees,
}: {
  lead: Lead;
  assignees: { id: string; name: string | null }[];
}) {
  const [v, setV] = React.useState({
    assigneeId: "",
    date: "",
    time: "10:00",
    durationMinutes: "45",
    address: lead.address,
    notes: "",
    emailLead: Boolean(lead.email),
  });
  const set =
    (k: keyof typeof v) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setV((s) => ({
        ...s,
        [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value,
      }));
  const { errors, pending, run } = useSubmit("Walkthrough booked");
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          bookWalkthroughAction(lead.id, { ...v, durationMinutes: Number(v.durationMinutes) }),
        );
      }}
    >
      <Field label="Who visits" error={errors.assigneeId}>
        <select className={sel} value={v.assigneeId} onChange={set("assigneeId")}>
          <option value="">Choose a team member</option>
          {assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name ?? "Unnamed"}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Length">
        <select className={sel} value={v.durationMinutes} onChange={set("durationMinutes")}>
          {[30, 45, 60, 90].map((m) => (
            <option key={m} value={m}>
              {m} min
            </option>
          ))}
        </select>
      </Field>
      <Field label="Date" error={errors.date}>
        <input
          type="date"
          className={sel}
          value={v.date}
          min={torontoNow()}
          onChange={set("date")}
        />
      </Field>
      <Field label="Start time" error={errors.time}>
        <input type="time" className={sel} value={v.time} step={900} onChange={set("time")} />
      </Field>
      <Field label="Site address" error={errors.address} className="sm:col-span-2">
        <input className={sel} value={v.address} onChange={set("address")} />
      </Field>
      <Field label="Notes for the visit" className="sm:col-span-2">
        <Textarea rows={2} value={v.notes} onChange={set("notes")} />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-[15px] text-ink sm:col-span-2">
        <input
          type="checkbox"
          className="size-5 accent-green"
          checked={v.emailLead}
          disabled={!lead.email}
          onChange={set("emailLead")}
        />
        Email {lead.name.split(" ")[0]} a calendar invite
      </label>
      <Button type="submit" size="sm" disabled={pending} className="self-start">
        {pending ? "Booking…" : "Book walkthrough"}
      </Button>
    </form>
  );
}

function QuoteStart({
  leadId,
  templates,
}: {
  leadId: string;
  templates: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [templateId, setTemplateId] = React.useState("");
  const [pending, start] = React.useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createQuoteAction({ leadId, templateId: templateId || null });
          if (!r.ok) return void toast.error(r.error);
          router.push(`/admin/leads/quotes/${r.quoteId}`);
        });
      }}
    >
      <Field label="Start from" className="min-w-56 flex-1">
        <select className={sel} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
          <option value="">Blank quote</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Creating…" : "Create quote"}
      </Button>
    </form>
  );
}
