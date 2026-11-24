import Link from "next/link";
import {
  Briefcase,
  CreditCard,
  FileText,
  Gift,
  KeyRound,
  MessageSquare,
  NotebookPen,
  PawPrint,
  RefreshCw,
  Star,
  TriangleAlert,
} from "lucide-react";

import { formatCents } from "@/lib/money";
import { ENTRY_LABEL, PLAN_LABEL, PROPERTY_TYPE_LABEL } from "@/lib/client-labels";
import type { ActivityItem } from "@/server/services/clients/profile";

import { Card } from "./card";
import { RevealAccess } from "./reveal-access";

export { Card };

export const when = (d: Date, withTime = true) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(d);
const minuteLabel = (m: number) =>
  new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, 0, 1, 0, m)),
  );

type Contact = {
  id: string;
  firstName: string;
  lastName: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  isBilling: boolean;
  user: { status: string; roles: { role: { key: string } }[] } | null;
};

export function portalLabel(c: Pick<Contact, "user">) {
  if (!c.user) return "No portal login";
  if (c.user.status !== "ACTIVE") return "Portal access off";
  return c.user.roles.some((r) => r.role.key === "CLIENT")
    ? "Portal: full access"
    : "Portal: assigned locations";
}

export function ContactCard({
  contacts,
  client,
}: {
  contacts: Contact[];
  client: { email: string | null; phone: string | null; billing: string | null };
}) {
  return (
    <Card
      title="Contact"
      action={
        <Link href="properties#contacts" className="text-sm font-semibold text-green underline">
          Manage
        </Link>
      }
    >
      <ul className="flex flex-col divide-y divide-line">
        {contacts.slice(0, 4).map((c) => (
          <li key={c.id} className="flex flex-col gap-0.5 py-2 first:pt-0">
            <p className="font-semibold text-ink">
              {[c.firstName, c.lastName].filter(Boolean).join(" ")}
              {c.title ? <span className="font-normal text-ink-muted"> · {c.title}</span> : null}
            </p>
            <p className="text-xs text-ink-muted">
              {[c.isPrimary && "Primary", c.isBilling && "Billing", portalLabel(c)]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {c.email && (
              <a href={`mailto:${c.email}`} className="text-[15px] text-green underline">
                {c.email}
              </a>
            )}
            {c.phone && (
              <a href={`tel:${c.phone}`} className="text-[15px] text-green underline">
                {c.phone}
              </a>
            )}
          </li>
        ))}
        {!contacts.length && (
          <li className="text-ink-2">{client.email ?? client.phone ?? "No contacts yet."}</li>
        )}
      </ul>
      {client.billing && (
        <p className="mt-3 border-t border-line pt-3 text-sm text-ink-2">
          <span className="font-semibold text-ink">Billing:</span> {client.billing}
        </p>
      )}
    </Card>
  );
}

type Prop = {
  id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  postalCode: string;
  type: string;
  sqft: number | null;
  bedrooms: number;
  bathrooms: number;
  hasPets: boolean;
  petNotes: string | null;
  parkingNotes: string | null;
  hazards: string | null;
  entryMethod: string;
  accessCodeEnc: string | null;
  alarmCodeEnc: string | null;
  accessNotesEnc: string | null;
  zone: { name: string } | null;
  checklistTemplate: { name: string } | null;
  keys: { tag: string; status: string }[];
};

export function PropertyCard({
  p,
  canReveal,
  more,
}: {
  p: Prop;
  canReveal: boolean;
  more: number;
}) {
  return (
    <Card
      title={p.label ? `Property · ${p.label}` : "Property"}
      action={
        more ? (
          <Link href="properties" className="text-sm font-semibold text-green underline">
            +{more} more
          </Link>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3 text-[15px]">
        <div>
          <p className="font-semibold text-ink">
            {p.line1}
            {p.line2 ? `, ${p.line2}` : ""}
          </p>
          <p className="text-ink-2">
            {p.city} {p.postalCode}
            {p.zone ? ` · ${p.zone.name}` : " · outside service zones"}
          </p>
          <p className="text-sm text-ink-muted">
            {[
              PROPERTY_TYPE_LABEL[p.type],
              p.sqft && `${p.sqft.toLocaleString("en-CA")} sq ft`,
              `${p.bedrooms} bed`,
              `${p.bathrooms} bath`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <p className="flex items-center gap-1.5 text-ink-2">
          <KeyRound aria-hidden className="size-4" /> {ENTRY_LABEL[p.entryMethod]}
          {p.keys.length
            ? ` · keys ${p.keys.map((k) => `${k.tag} (${k.status.toLowerCase().replace(/_/g, " ")})`).join(", ")}`
            : ""}
        </p>
        <RevealAccess
          propertyId={p.id}
          canReveal={canReveal}
          has={{
            accessCode: Boolean(p.accessCodeEnc),
            alarmCode: Boolean(p.alarmCodeEnc),
            accessNotes: Boolean(p.accessNotesEnc),
          }}
        />
        {p.hasPets && (
          <p className="flex items-start gap-1.5 text-ink-2">
            <PawPrint aria-hidden className="mt-0.5 size-4 shrink-0" />{" "}
            {p.petNotes ?? "Pets in the home"}
          </p>
        )}
        {p.hazards && (
          <p className="flex items-start gap-1.5 text-coral">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {p.hazards}
          </p>
        )}
        {p.parkingNotes && (
          <p className="text-sm text-ink-2">
            <span className="font-semibold text-ink">Parking:</span> {p.parkingNotes}
          </p>
        )}
        {p.checklistTemplate && (
          <p className="text-sm text-ink-muted">Checklist: {p.checklistTemplate.name}</p>
        )}
      </div>
    </Card>
  );
}

type Plan = {
  id: string;
  frequency: string;
  status: string;
  startDate: Date;
  windowStartMinute: number;
  windowMinutes: number;
  priceCents: number;
  pausedUntil: Date | null;
  service: { name: string };
  property: { label: string | null; line1: string };
};

export function PlanCard({
  plans,
  nextVisit,
}: {
  plans: Plan[];
  nextVisit: { at: Date; number: number; id: string } | null;
}) {
  return (
    <Card title="Recurring plan">
      {plans.length ? (
        <ul className="flex flex-col gap-3">
          {plans.map((p) => (
            <li key={p.id} className="flex flex-col gap-0.5 text-[15px]">
              <p className="font-semibold text-ink">
                {p.service.name} · {PLAN_LABEL[p.frequency]}
                {p.status === "PAUSED" ? (
                  <span className="ml-1 text-sun-ink">
                    (paused{p.pausedUntil ? ` until ${when(p.pausedUntil, false)}` : ""})
                  </span>
                ) : null}
              </p>
              <p className="text-ink-2">
                {minuteLabel(p.windowStartMinute)}–
                {minuteLabel(p.windowStartMinute + p.windowMinutes)} · {formatCents(p.priceCents)}{" "}
                per visit
              </p>
              <p className="text-sm text-ink-muted">
                {p.property.label ?? p.property.line1} · since {when(p.startDate, false)}
              </p>
            </li>
          ))}
          {nextVisit && (
            <li className="text-sm text-ink-2">
              Next visit:{" "}
              <Link
                className="font-semibold text-green underline"
                href={`/admin/jobs/${nextVisit.id}`}
              >
                J-{nextVisit.number}
              </Link>
              , {when(nextVisit.at)}
            </li>
          )}
        </ul>
      ) : (
        <p className="text-ink-2">No recurring plan.</p>
      )}
    </Card>
  );
}

export function CreditsCard({
  creditCents,
  credits,
  referrals,
  giftCards,
  clientId,
}: {
  creditCents: number;
  credits: { id: string; number: string; amountCents: number; reason: string; status: string }[];
  referrals: {
    id: string;
    code: string;
    status: string;
    rewardCents: number;
    referrerClientId: string;
    referrer: { id: string; displayName: string };
    referred: { id: string; displayName: string } | null;
    referredEmail: string | null;
  }[];
  giftCards: { id: string; code: string; balanceCents: number }[];
  clientId: string;
}) {
  return (
    <Card title="Referrals & credits">
      <p className="text-[15px] text-ink-2">
        Account credit: <span className="font-semibold text-ink">{formatCents(creditCents)}</span>
      </p>
      {credits.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {credits.map((c) => (
            <li key={c.id}>
              {c.number} · {formatCents(c.amountCents)} · {c.reason}{" "}
              <span className="text-ink-muted">({c.status.toLowerCase()})</span>
            </li>
          ))}
        </ul>
      )}
      <ul className="mt-3 flex flex-col gap-1.5 border-t border-line pt-3 text-sm">
        {referrals.map((r) => (
          <li key={r.id}>
            {r.referrerClientId === clientId ? (
              <>
                Referred{" "}
                {r.referred ? (
                  <Link className="text-green underline" href={`/admin/clients/${r.referred.id}`}>
                    {r.referred.displayName}
                  </Link>
                ) : (
                  (r.referredEmail ?? "a friend")
                )}
              </>
            ) : (
              <>
                Referred by{" "}
                <Link className="text-green underline" href={`/admin/clients/${r.referrer.id}`}>
                  {r.referrer.displayName}
                </Link>
              </>
            )}{" "}
            · {r.code} · {r.status.toLowerCase()}
            {r.rewardCents ? ` · ${formatCents(r.rewardCents)}` : ""}
          </li>
        ))}
        {giftCards.map((g) => (
          <li key={g.id}>
            Bought gift card {g.code} · {formatCents(g.balanceCents)} left
          </li>
        ))}
        {!referrals.length && !giftCards.length && (
          <li className="text-ink-muted">No referrals or gift cards.</li>
        )}
      </ul>
    </Card>
  );
}

const ICON = {
  job: Briefcase,
  payment: CreditCard,
  message: MessageSquare,
  rating: Star,
  note: NotebookPen,
  plan: RefreshCw,
  ticket: FileText,
} as const;

export function ActivityFeed({ items }: { items: ActivityItem[] }) {
  return (
    <Card title="Activity">
      {items.length ? (
        <ol className="flex flex-col gap-4" aria-label="Client activity">
          {items.map((a, i) => {
            const Icon = ICON[a.kind] ?? Gift;
            return (
              <li key={i} className="flex gap-3">
                <span
                  aria-hidden
                  className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-admin-ground text-ink-2"
                >
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-ink">
                    {a.href ? (
                      <Link href={a.href} className="hover:underline">
                        {a.title}
                      </Link>
                    ) : (
                      a.title
                    )}
                  </p>
                  {a.detail && <p className="text-sm whitespace-pre-line text-ink-2">{a.detail}</p>}
                  <p className="text-xs text-ink-muted">{when(a.at)}</p>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-ink-2">No activity yet.</p>
      )}
    </Card>
  );
}
