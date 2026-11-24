import Link from "next/link";

import { SettingForm } from "@/components/admin/settings/setting-form";
import { PageHeader } from "@/components/ui/page-header";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { readSettings } from "@/server/services/settings/store";

export const metadata = { title: "Policies" };
const card = "flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5";
const h2 = "font-display text-lg font-bold text-ink";

/** Business policies read by booking, the portal, billing and the staff app on every request. */
export default async function PoliciesPage() {
  const user = await requirePermission("settings.view", { resource: "/admin/settings/policies" });
  const canEdit = can(user, "settings.manage");
  const s = await readSettings([
    "policy.cancellation",
    "policy.deposit",
    "policy.reclean",
    "policy.lockout",
    "booking",
    "staff.geofence",
    "notifications.quietHours",
    "retention",
  ]);
  const v = (k: keyof typeof s) => s[k] as Record<string, unknown>;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Policies"
        description="Fees and windows clients agree to at booking. New values apply from the next booking, change or invoice."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Policies" },
        ]}
      />
      <section aria-labelledby="cx-h" className={card}>
        <h2 id="cx-h" className={h2}>
          Cancellation and rescheduling
        </h2>
        <SettingForm
          settingKey="policy.cancellation"
          canEdit={canEdit}
          value={v("policy.cancellation")}
          columns={3}
          fields={[
            {
              name: "windowHours",
              label: "Free until",
              kind: "int",
              suffix: "hours before",
              min: 0,
              max: 336,
            },
            {
              name: "feeBps",
              label: "Late fee",
              kind: "percent",
              hint: "Of the visit price",
              min: 0,
              max: 100,
            },
            { name: "minFeeCents", label: "Minimum late fee", kind: "money", min: 0 },
          ]}
        />
      </section>
      <section aria-labelledby="dep-h" className={card}>
        <h2 id="dep-h" className={h2}>
          Deposit
        </h2>
        <SettingForm
          settingKey="policy.deposit"
          canEdit={canEdit}
          value={v("policy.deposit")}
          columns={3}
          fields={[
            {
              name: "mode",
              label: "At booking",
              kind: "select",
              options: [
                { value: "card_on_file", label: "Save the card, charge after the visit" },
                { value: "deposit", label: "Charge a deposit" },
                { value: "preauth", label: "Hold an amount on the card" },
              ],
            },
            {
              name: "depositBps",
              label: "Deposit",
              kind: "percent",
              hint: "Of the booking total (deposit mode)",
              min: 0,
              max: 100,
            },
            {
              name: "preauthCents",
              label: "Hold amount",
              kind: "money",
              hint: "Hold mode",
              min: 0,
            },
          ]}
        />
      </section>
      <section aria-labelledby="rc-h" className={card}>
        <h2 id="rc-h" className={h2}>
          Re-clean guarantee
        </h2>
        <SettingForm
          settingKey="policy.reclean"
          canEdit={canEdit}
          value={v("policy.reclean")}
          fields={[
            {
              name: "claimWindowHours",
              label: "Claim window",
              kind: "int",
              suffix: "hours after completion",
              min: 1,
              max: 168,
            },
            {
              name: "billable",
              label: "Bill re-cleans",
              kind: "checkbox",
              hint: "Off = re-cleans are free (the guarantee)",
            },
          ]}
        />
      </section>
      <section aria-labelledby="lo-h" className={card}>
        <h2 id="lo-h" className={h2}>
          Lockout / no access
        </h2>
        <SettingForm
          settingKey="policy.lockout"
          canEdit={canEdit}
          value={v("policy.lockout")}
          columns={3}
          fields={[
            {
              name: "feeCents",
              label: "Lockout fee",
              kind: "money",
              hint: "Charged when the team can't get in (at least this, or the visit fee if higher)",
              min: 0,
            },
          ]}
        />
      </section>
      <section aria-labelledby="bk-h" className={card}>
        <h2 id="bk-h" className={h2}>
          Booking and scheduling
        </h2>
        <SettingForm
          settingKey="booking"
          canEdit={canEdit}
          value={v("booking")}
          columns={3}
          fields={[
            {
              name: "arrivalWindowMinutes",
              label: "Arrival window",
              kind: "int",
              suffix: "minutes",
              min: 30,
              max: 480,
            },
            {
              name: "windowStepMinutes",
              label: "Window start every",
              kind: "int",
              suffix: "minutes",
              min: 15,
              max: 240,
            },
            {
              name: "leadTimeHours",
              label: "Book at least",
              kind: "int",
              suffix: "hours ahead",
              min: 0,
              max: 336,
            },
            {
              name: "generateWeeksAhead",
              label: "Recurring visits created",
              kind: "int",
              suffix: "weeks ahead",
              min: 1,
              max: 26,
            },
            {
              name: "lateCheckInMinutes",
              label: "Late after",
              kind: "int",
              suffix: "minutes past window start",
              min: 5,
              max: 120,
            },
            {
              name: "travelBufferMinutes",
              label: "Travel buffer",
              kind: "int",
              suffix: "minutes",
              min: 0,
              max: 120,
            },
            {
              name: "maxDailyHours",
              label: "Max per cleaner",
              kind: "int",
              suffix: "hours a day",
              min: 1,
              max: 14,
            },
          ]}
        />
      </section>
      <section aria-labelledby="gf-h" className={card}>
        <h2 id="gf-h" className={h2}>
          Staff app
        </h2>
        <SettingForm
          settingKey="staff.geofence"
          canEdit={canEdit}
          value={v("staff.geofence")}
          columns={3}
          fields={[
            {
              name: "radiusMeters",
              label: "Check-in geofence",
              kind: "int",
              suffix: "metres",
              min: 25,
              max: 2000,
            },
          ]}
        />
        <SettingForm
          settingKey="notifications.quietHours"
          canEdit={canEdit}
          value={v("notifications.quietHours")}
          columns={3}
          fields={[
            { name: "start", label: "No texts from", kind: "time" },
            {
              name: "end",
              label: "Until",
              kind: "time",
              hint: "Toronto time; same-day visit updates are exempt",
            },
          ]}
        />
      </section>
      <section aria-labelledby="ret-h" className={card}>
        <div>
          <h2 id="ret-h" className={h2}>
            Data retention
          </h2>
          <p className="text-ink-2">
            Personal information is deleted or anonymised once it&apos;s older than this, every
            night at 3:30. 0 keeps it forever. Photos that document an open incident or insurance
            claim are kept until it closes. Invoices and payments are kept for CRA (6 years) and
            aren&apos;t affected.
          </p>
        </div>
        <SettingForm
          settingKey="retention"
          canEdit={canEdit}
          value={v("retention")}
          columns={3}
          fields={[
            {
              name: "jobPhotosMonths",
              label: "Job photos",
              kind: "int",
              suffix: "months",
              min: 0,
              max: 120,
            },
            {
              name: "messageLogMonths",
              label: "Email and SMS log",
              kind: "int",
              suffix: "months",
              min: 0,
              max: 120,
            },
            {
              name: "webhookPayloadDays",
              label: "Webhook payloads",
              kind: "int",
              suffix: "days",
              min: 0,
              max: 3650,
            },
            {
              name: "abandonedLeadMonths",
              label: "Unfinished online bookings",
              kind: "int",
              suffix: "months",
              min: 0,
              max: 120,
            },
            {
              name: "chatTranscriptMonths",
              label: "Website chats (unknown visitors)",
              kind: "int",
              suffix: "months",
              min: 0,
              max: 120,
            },
            {
              name: "auditLogYears",
              label: "Audit log",
              kind: "int",
              suffix: "years",
              min: 0,
              max: 25,
            },
          ]}
        />
      </section>
      <section aria-labelledby="more-h" className={card}>
        <h2 id="more-h" className={h2}>
          Checklists and SLAs
        </h2>
        <ul className="flex flex-col gap-2 text-[15px]">
          <li>
            <Link className="font-semibold text-green underline" href="/admin/quality/checklists">
              Checklist templates
            </Link>{" "}
            <span className="text-ink-2">— room-by-room tasks per service, photo requirements</span>
          </li>
          <li>
            <Link className="font-semibold text-green underline" href="/admin/settings/support">
              SLA policies
            </Link>{" "}
            <span className="text-ink-2">— response targets per ticket type and priority</span>
          </li>
        </ul>
      </section>
    </div>
  );
}
