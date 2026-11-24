"use client";

import * as React from "react";
import { CalendarCheck, DollarSign, Inbox, Sparkles, Star, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { OptionCard } from "@/components/ui/option-card";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressSteps } from "@/components/ui/progress-steps";
import { StatCard } from "@/components/ui/stat-card";
import { StatusChip } from "@/components/ui/status-chip";
import { Stepper } from "@/components/ui/stepper";
import { INVOICE_STATUSES, JOB_STATUSES, LEAD_STATUSES, TICKET_STATUSES } from "@/lib/status";

import { Demo, Section } from "./section";

const services = [
  { id: "regular", title: "Regular clean", description: "Upkeep" },
  { id: "deep", title: "Deep clean", description: "Top to bottom" },
  { id: "move", title: "Move-in / out", description: "Empty home" },
  { id: "airbnb", title: "Airbnb turnover", description: "Between guests" },
];

const addOns = [
  { id: "oven", title: "Inside oven", meta: "+$35" },
  { id: "fridge", title: "Inside fridge", meta: "+$30" },
  { id: "windows", title: "Interior windows", meta: "+$45" },
];

export function DomainDemo() {
  const [service, setService] = React.useState("regular");
  const [extras, setExtras] = React.useState<string[]>(["oven"]);
  const [beds, setBeds] = React.useState(2);
  const [baths, setBaths] = React.useState(1);
  const [step, setStep] = React.useState(0);
  const steps = ["Your home", "Plan & extras", "Date & time", "Details & pay"];

  return (
    <Section id="domain" title="Domain components">
      <Demo title="StatusChip — jobs">
        {Object.keys(JOB_STATUSES).map((s) => (
          <StatusChip key={s} kind="job" status={s as keyof typeof JOB_STATUSES} />
        ))}
      </Demo>
      <Demo title="StatusChip — invoices · tickets · leads">
        {Object.keys(INVOICE_STATUSES).map((s) => (
          <StatusChip key={`i-${s}`} kind="invoice" status={s as keyof typeof INVOICE_STATUSES} />
        ))}
        {Object.keys(TICKET_STATUSES).map((s) => (
          <StatusChip key={`t-${s}`} kind="ticket" status={s as keyof typeof TICKET_STATUSES} />
        ))}
        {Object.keys(LEAD_STATUSES).map((s) => (
          <StatusChip key={`l-${s}`} kind="lead" status={s as keyof typeof LEAD_STATUSES} />
        ))}
      </Demo>

      <Demo title="StatCard" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Revenue this week"
          value="$12,480"
          delta={8.2}
          deltaLabel="vs last week"
          icon={DollarSign}
        />
        <StatCard
          label="Bookings"
          value="64"
          delta={-3.1}
          deltaLabel="vs last week"
          icon={CalendarCheck}
        />
        <StatCard
          label="Late check-ins"
          value="2"
          delta={-50}
          deltaLabel="vs last week"
          inverse
          icon={Users}
        />
        <StatCard label="Average rating" value="4.8" delta={0} deltaLabel="no change" icon={Star} />
      </Demo>

      <div className="grid gap-8 lg:grid-cols-2">
        <Demo title="OptionCard — single select (service)" className="block">
          <div role="group" aria-label="Service" className="grid gap-3 sm:grid-cols-2">
            {services.map((s) => (
              <OptionCard
                key={s.id}
                title={s.title}
                description={s.description}
                selected={service === s.id}
                onClick={() => setService(s.id)}
              />
            ))}
          </div>
        </Demo>
        <Demo title="OptionCard — multi select (add-ons)" className="block">
          <div role="group" aria-label="Add-ons" className="grid gap-3">
            {addOns.map((a) => (
              <OptionCard
                key={a.id}
                title={a.title}
                meta={a.meta}
                icon={Sparkles}
                selected={extras.includes(a.id)}
                onClick={() =>
                  setExtras((x) => (x.includes(a.id) ? x.filter((i) => i !== a.id) : [...x, a.id]))
                }
              />
            ))}
          </div>
        </Demo>
      </div>

      <Demo title="Stepper" className="grid gap-4 sm:grid-cols-2">
        <Stepper label="Bedrooms" value={beds} onChange={setBeds} min={0} max={8} />
        <Stepper label="Bathrooms" value={baths} onChange={setBaths} min={1} max={6} />
      </Demo>

      <Demo title="ProgressSteps" className="block">
        <ProgressSteps steps={steps} current={step} />
        <div className="mt-4 flex gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={step === 0}
            onClick={() => setStep((s) => s - 1)}
          >
            Back
          </Button>
          <Button
            size="sm"
            disabled={step === steps.length - 1}
            onClick={() => setStep((s) => s + 1)}
          >
            Continue
          </Button>
        </div>
      </Demo>

      <Demo title="PageHeader" className="block rounded-card-admin bg-admin-ground p-6">
        <PageHeader
          title="Clients"
          description="1,284 active clients across 6 cities"
          breadcrumbs={[{ label: "Admin", href: "/dev/layouts/admin" }, { label: "Clients" }]}
          actions={
            <>
              <Button variant="secondary" size="sm">
                Export CSV
              </Button>
              <Button size="sm">New client</Button>
            </>
          }
        />
      </Demo>

      <Demo title="EmptyState" className="block">
        <EmptyState
          icon={Inbox}
          title="No open tickets"
          description="When a client raises a complaint or re-clean request it will show up here."
          action={<Button variant="secondary">View resolved</Button>}
        />
      </Demo>
    </Section>
  );
}
