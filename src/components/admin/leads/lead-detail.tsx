import Link from "next/link";
import {
  CalendarDays,
  FileText,
  Mail,
  MapPin,
  MessageSquare,
  NotebookPen,
  Phone,
  RefreshCw,
  Users,
} from "lucide-react";

import { formatCents } from "@/lib/money";
import { SOURCE_LABEL, STATUS_LABEL, leadType, type Pipeline } from "@/lib/pipeline";
import { quoteLabel } from "@/lib/quote-math";
import type { LeadDetail } from "@/server/services/crm/leads";
import { leadName } from "@/server/services/crm/leads";
import type { LeadTemplate } from "@/server/services/crm/lead-messages";

import { Chip } from "./lead-card";
import { LeadActionsPanel } from "./lead-actions-panel";
import { LeadDetailsForm } from "./lead-details-form";
import { OwnerSelect, TaskCheckbox } from "./lead-controls";
import { SlaText } from "./sla-text";

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
const ICON = {
  NOTE: NotebookPen,
  CALL: Phone,
  EMAIL: Mail,
  SMS: MessageSquare,
  MEETING: CalendarDays,
  STATUS_CHANGE: RefreshCw,
} as const;
const QUOTE_STATUS: Record<string, string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  VIEWED: "Viewed",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  EXPIRED: "Expired",
  SUPERSEDED: "Replaced",
};

function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="border-t border-line px-6 py-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-display text-base font-bold text-ink">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function LeadDetailPanel({
  lead,
  owners,
  assignees,
  templates,
  quoteTemplates,
  canEdit,
}: {
  lead: LeadDetail;
  owners: { id: string; name: string | null }[];
  assignees: { id: string; name: string | null }[];
  templates: LeadTemplate[];
  quoteTemplates: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const labels = STATUS_LABEL[lead.pipeline as Pipeline] as Record<string, string>;
  const name = leadName(lead);
  const address = [lead.addressLine1, lead.city, lead.postalCode].filter(Boolean).join(", ");
  return (
    <article className="flex flex-col" data-lead-id={lead.id}>
      <header className="flex flex-col gap-2 px-6 pt-6 pr-16 pb-5">
        <p className="text-sm text-ink-muted">
          L-{lead.number} · {SOURCE_LABEL[lead.source] ?? lead.source} · created{" "}
          {when(lead.createdAt)}
        </p>
        <h2 className="font-display text-2xl font-bold text-ink">{name}</h2>
        {lead.companyName && (
          <p className="-mt-1 text-ink-2">
            {[lead.firstName, lead.lastName].filter(Boolean).join(" ")}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone="blue">
            {labels[lead.status] ?? (lead.status === "WAITLIST" ? "Waitlist" : lead.status)}
          </Chip>
          <Chip tone={leadType(lead) === "Commercial" ? "blue" : "green"}>{leadType(lead)}</Chip>
          {lead.estimatedValueCents ? <Chip>{formatCents(lead.estimatedValueCents)}</Chip> : null}
          <SlaText
            status={lead.status}
            slaDueAt={lead.slaDueAt?.toISOString() ?? null}
            firstRespondedAt={lead.firstRespondedAt?.toISOString() ?? null}
          />
        </div>
        {lead.status === "LOST" && lead.lostReason && (
          <p className="text-sm text-coral">Lost: {lead.lostReason}</p>
        )}
        {lead.client && (
          <p className="text-sm text-ink-2">
            Client:{" "}
            <Link
              className="font-semibold text-green underline"
              href={`/admin/clients/${lead.client.id}`}
            >
              {lead.client.displayName}
            </Link>{" "}
            ({lead.client.status.toLowerCase()})
          </p>
        )}
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
          {lead.phone && (
            <a
              className="inline-flex min-h-11 items-center gap-1.5 text-green underline"
              href={`tel:${lead.phone}`}
            >
              <Phone aria-hidden className="size-4" />
              {lead.phone}
            </a>
          )}
          {lead.email && (
            <a
              className="inline-flex min-h-11 items-center gap-1.5 text-green underline"
              href={`mailto:${lead.email}`}
            >
              <Mail aria-hidden className="size-4" />
              {lead.email}
            </a>
          )}
          {address && (
            <span className="inline-flex min-h-11 items-center gap-1.5 text-ink-2">
              <MapPin aria-hidden className="size-4" />
              {address}
            </span>
          )}
        </div>
        <div className="mt-1 max-w-xs">
          <OwnerSelect
            leadId={lead.id}
            ownerId={lead.ownerId}
            owners={owners}
            disabled={!canEdit}
          />
        </div>
      </header>

      {canEdit && (
        <div className="border-t border-line px-6 py-5">
          <LeadActionsPanel
            lead={{
              id: lead.id,
              name,
              email: lead.email,
              phone: lead.phone,
              address,
              pipeline: lead.pipeline,
              ownerId: lead.ownerId,
            }}
            templates={templates}
            assignees={assignees}
            quoteTemplates={quoteTemplates}
          />
        </div>
      )}

      {lead.pipeline === "SALES" && (
        <Section title="Quotes" action={<FileText aria-hidden className="size-4 text-ink-muted" />}>
          {lead.quotes.length ? (
            <ul className="flex flex-col divide-y divide-line">
              {lead.quotes.map((q) => (
                <li key={q.id} className="flex items-center justify-between gap-3 py-2">
                  <Link
                    href={`/admin/leads/quotes/${q.id}`}
                    className="min-h-11 py-2 font-semibold text-ink hover:underline"
                  >
                    {quoteLabel(q)}
                    <span className="block text-xs font-normal text-ink-muted">{q.title}</span>
                  </Link>
                  <span className="text-right text-sm">
                    <span className="block tabular-nums">{formatCents(q.totalCents)}</span>
                    <span className="text-ink-muted">{QUOTE_STATUS[q.status]}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-2">No quotes yet.</p>
          )}
        </Section>
      )}

      <Section title="Tasks">
        {lead.tasks.length ? (
          <ul className="flex flex-col gap-1">
            {lead.tasks.map((t) => (
              <li key={t.id}>
                <TaskCheckbox
                  task={{
                    id: t.id,
                    title: t.title,
                    done: t.status === "DONE",
                    due: t.dueAt ? when(t.dueAt) : null,
                    overdue: Boolean(t.dueAt && t.status === "OPEN" && t.dueAt < new Date()),
                    assignee: t.assignee?.name ?? null,
                    reminder: t.remindAt ? when(t.remindAt) : null,
                  }}
                  disabled={!canEdit}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">No follow-ups scheduled.</p>
        )}
      </Section>

      {lead.walkthroughs.length > 0 && (
        <Section
          title="Walkthroughs"
          action={<Users aria-hidden className="size-4 text-ink-muted" />}
        >
          <ul className="flex flex-col gap-2 text-[15px]">
            {lead.walkthroughs.map((w) => (
              <li key={w.id} className="rounded-xl border border-line p-3">
                <p className="font-semibold text-ink">
                  {when(w.startsAt)} · {w.assignee.name}
                </p>
                <p className="text-ink-2">
                  {w.address} · {w.status.toLowerCase()}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Details">
        <LeadDetailsForm
          lead={{
            id: lead.id,
            firstName: lead.firstName,
            lastName: lead.lastName,
            companyName: lead.companyName,
            email: lead.email,
            phone: lead.phone,
            addressLine1: lead.addressLine1,
            city: lead.city,
            postalCode: lead.postalCode,
            propertyType: lead.propertyType,
            sqft: lead.sqft,
            bedrooms: lead.bedrooms,
            bathrooms: lead.bathrooms,
            estimatedValueCents: lead.estimatedValueCents,
            service: lead.service ? { name: lead.service.name } : null,
            frequency: lead.frequency,
          }}
          canEdit={canEdit}
        />
        {(lead.utmSource || lead.landingPage) && (
          <p className="mt-3 text-sm text-ink-muted">
            Attribution:{" "}
            {[lead.utmSource, lead.utmMedium, lead.utmCampaign].filter(Boolean).join(" / ") ||
              "direct"}
            {lead.landingPage ? ` · landed on ${lead.landingPage}` : ""}
          </p>
        )}
        {lead.message && (
          <p className="mt-3 rounded-xl bg-admin-ground p-3 text-[15px] whitespace-pre-line text-ink-2">
            {lead.message}
          </p>
        )}
      </Section>

      <Section title="Activity">
        <ol className="flex flex-col gap-4" aria-label="Activity timeline">
          {lead.activities.map((a) => {
            const Icon = ICON[a.type];
            return (
              <li key={a.id} className="flex gap-3">
                <span
                  aria-hidden
                  className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-admin-ground text-ink-2"
                >
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-ink-muted">
                    {a.type === "STATUS_CHANGE"
                      ? "Stage"
                      : a.type.charAt(0) + a.type.slice(1).toLowerCase()}{" "}
                    · {when(a.occurredAt)}
                    {a.actor?.name ? ` · ${a.actor.name}` : ""}
                  </p>
                  <p className="text-[15px] whitespace-pre-line text-ink">{a.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </Section>
    </article>
  );
}
