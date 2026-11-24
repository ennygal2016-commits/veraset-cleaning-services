"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  BOOKING_FREQUENCIES,
  HOME_TYPES,
  SIZE_BANDS,
  type BookingFrequency,
  type HomeType,
  type SizeBandValue,
} from "@/lib/booking";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/marketing/forms/controls";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Stepper } from "@/components/ui/stepper";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  adminQuoteAction,
  adminSlotsAction,
  bookingSheetSetupAction,
  clientContextAction,
  createAdminBookingAction,
  findClientsAction,
} from "@/server/actions/admin-booking";

type Setup = Awaited<ReturnType<typeof bookingSheetSetupAction>>;
type Ctx = NonNullable<Awaited<ReturnType<typeof clientContextAction>>>;
type Quote = Extract<Awaited<ReturnType<typeof adminQuoteAction>>, { ok: true }>;
type Day = { date: string; windows: { start: string; label: string }[] };
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
const isHome = (t: string): t is HomeType => HOME_TYPES.some(([k]) => k === t);
const Label = ({ children }: { children: React.ReactNode }) => (
  <p className="text-xs font-semibold tracking-[0.08em] text-ink-muted uppercase">{children}</p>
);

/** "+ New booking" for the office: pricing engine + live slots, optional audited price override. */
export function AdminBookingSheet({
  open,
  onOpenChange,
  initialClientId = null,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialClientId?: string | null;
}) {
  const router = useRouter();
  const [setup, setSetup] = React.useState<Setup | null>(null);
  const [query, setQuery] = React.useState("");
  const [hits, setHits] = React.useState<{ id: string; title: string; subtitle: string }[]>([]);
  const [client, setClient] = React.useState<Ctx | null>(null);
  const [f, setF] = React.useState({
    propertyId: "",
    serviceSlug: "regular-cleaning",
    propertyType: "CONDO" as HomeType,
    sizeBand: "UNDER_1000" as SizeBandValue,
    bedrooms: 2,
    bathrooms: 1,
    addOnSlugs: [] as string[],
    dirtiness: 1 as 1 | 2 | 3,
    hasPets: false,
    frequency: "ONE_TIME" as BookingFrequency,
  });
  const [from, setFrom] = React.useState(today);
  const [days, setDays] = React.useState<Day[] | null>(null);
  const [day, setDay] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(null);
  const [quote, setQuote] = React.useState<Quote | null>(null);
  const [override, setOverride] = React.useState(false);
  const [overrideDollars, setOverrideDollars] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [emailClient, setEmailClient] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const set = (patch: Partial<typeof f>) => {
    setF((s) => ({ ...s, ...patch }));
    setSlot(null);
  };

  React.useEffect(() => {
    if (open && !setup) void bookingSheetSetupAction().then(setSetup);
  }, [open, setup]);
  React.useEffect(() => {
    if (client || query.trim().length < 2) return setHits([]);
    const t = setTimeout(() => void findClientsAction(query).then(setHits), 200);
    return () => clearTimeout(t);
  }, [query, client]);

  const base = client && f.propertyId ? { clientId: client.id, ...f } : null;
  const key = JSON.stringify(base);
  React.useEffect(() => {
    if (!base) return;
    void adminQuoteAction({ ...base, windowStart: slot }).then((r) => {
      if (!r.ok) return setError(r.error);
      setQuote(r);
      setError(null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, slot]);
  React.useEffect(() => {
    if (!base) return;
    setDays(null);
    void adminSlotsAction(base, from).then((r) => {
      if (!r.ok) return setError(r.error);
      setDays(r.days);
      setDay((d) =>
        d && r.days.some((x) => x.date === d)
          ? d
          : (r.days.find((x) => x.windows.length)?.date ?? null),
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, from]);

  const pickClient = async (id: string) => {
    const ctx = await clientContextAction(id);
    if (!ctx) return;
    setClient(ctx);
    const p = ctx.properties.find((x) => x.zoneId) ?? ctx.properties[0];
    if (p)
      set({
        propertyId: p.id,
        propertyType: isHome(p.type) ? p.type : "HOUSE",
        sizeBand: (p.sizeBand ?? "UNDER_1000") as SizeBandValue,
        bedrooms: p.bedrooms,
        bathrooms: Math.max(1, p.bathrooms),
        hasPets: p.hasPets,
      });
  };
  // Opened for a specific client (profile "+ Book job"): preselect them.
  React.useEffect(() => {
    if (open && initialClientId && client?.id !== initialClientId) void pickClient(initialClientId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialClientId]);
  const reset = () => {
    setClient(null);
    setQuery("");
    setQuote(null);
    setDays(null);
    setSlot(null);
    setOverride(false);
    setOverrideDollars("");
    setReason("");
    setNotes("");
    setError(null);
  };
  const overrideCents =
    override && overrideDollars ? Math.round(Number(overrideDollars) * 100) : null;
  const submit = () =>
    start(async () => {
      if (!base || !slot) return setError("Choose an arrival window.");
      if (override && (overrideCents === null || Number.isNaN(overrideCents) || overrideCents < 0))
        return setError("Enter the override price.");
      const r = await createAdminBookingAction({
        ...base,
        windowStart: slot,
        instructions: notes,
        emailClient,
        override: override ? { preTaxCents: overrideCents!, reason } : null,
      });
      if (!r.ok) return setError(r.error);
      toast.success(`Booked J-${r.number}.`);
      onOpenChange(false);
      reset();
      router.push(`/admin/jobs/${r.jobId}`);
    });
  const service = setup?.catalog.services.find((s) => s.slug === f.serviceSlug);
  const windows = days?.find((d) => d.date === day)?.windows ?? [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b border-line p-5">
          <SheetTitle className="font-display text-xl">New booking</SheetTitle>
          <SheetDescription>
            Priced by the same engine as online booking. Confirmed immediately; no card needed.
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-6 p-5">
          <section className="flex flex-col gap-2">
            <Label>Client</Label>
            {client ? (
              <div className="flex items-center justify-between gap-3 rounded-option border border-line px-4 py-3">
                <div>
                  <p className="font-semibold text-ink">{client.displayName}</p>
                  <p className="text-sm text-ink-muted">
                    {[client.email, client.phone].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={reset}>
                  Change
                </Button>
              </div>
            ) : (
              <>
                <Input
                  aria-label="Find a client by name, phone or email"
                  placeholder="Name, phone or email"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  autoFocus
                />
                <ul className="flex flex-col gap-1">
                  {hits.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        onClick={() => void pickClient(h.id)}
                        className="flex min-h-11 w-full cursor-pointer flex-col rounded-option px-3 py-2 text-left hover:bg-admin-ground"
                      >
                        <span className="font-medium text-ink">{h.title}</span>
                        <span className="text-sm text-ink-muted">{h.subtitle}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {client && setup && (
            <>
              <FormField id="nb-property" label="Property">
                <NativeSelect
                  value={f.propertyId}
                  onChange={(e) => set({ propertyId: e.target.value })}
                >
                  {client.properties.map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.zoneId}>
                      {(p.label ? `${p.label} · ` : "") + p.line1}
                      {p.zoneId ? "" : " (outside service area)"}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField id="nb-service" label="Service">
                  <NativeSelect
                    value={f.serviceSlug}
                    onChange={(e) => set({ serviceSlug: e.target.value, addOnSlugs: [] })}
                  >
                    {setup.catalog.services.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField id="nb-freq" label="Frequency">
                  <NativeSelect
                    value={f.frequency}
                    onChange={(e) => set({ frequency: e.target.value as BookingFrequency })}
                  >
                    {BOOKING_FREQUENCIES.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField id="nb-type" label="Home type">
                  <NativeSelect
                    value={f.propertyType}
                    onChange={(e) => set({ propertyType: e.target.value as HomeType })}
                  >
                    {HOME_TYPES.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField id="nb-size" label="Size">
                  <NativeSelect
                    value={f.sizeBand}
                    onChange={(e) => set({ sizeBand: e.target.value as SizeBandValue })}
                  >
                    {SIZE_BANDS.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <Stepper
                  label="Bedrooms"
                  value={f.bedrooms}
                  min={0}
                  max={8}
                  onChange={(v) => set({ bedrooms: v })}
                />
                <Stepper
                  label="Bathrooms"
                  value={f.bathrooms}
                  min={1}
                  max={6}
                  onChange={(v) => set({ bathrooms: v })}
                />
              </div>
              {service && service.addOns.length > 0 && (
                <fieldset className="flex flex-col gap-2">
                  <legend>
                    <Label>Extras</Label>
                  </legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {service.addOns.map((a) => {
                      const on = f.addOnSlugs.includes(a.slug);
                      return (
                        <button
                          key={a.slug}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            set({
                              addOnSlugs: on
                                ? f.addOnSlugs.filter((x) => x !== a.slug)
                                : [...f.addOnSlugs, a.slug],
                            })
                          }
                          className={cn(
                            "min-h-11 cursor-pointer rounded-pill border px-3 text-sm font-medium",
                            on
                              ? "border-green bg-green-tint text-green-dark"
                              : "border-line-strong text-ink",
                          )}
                        >
                          {a.name} +{formatCents(a.priceCents)}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              <div className="flex flex-wrap items-center gap-6">
                <label className="flex items-center gap-2 text-[15px] font-medium text-ink">
                  <Switch checked={f.hasPets} onCheckedChange={(v) => set({ hasPets: v })} /> Pets
                </label>
                <FormField id="nb-dirt" label="Condition" className="min-w-48">
                  <NativeSelect
                    value={String(f.dirtiness)}
                    onChange={(e) => set({ dirtiness: Number(e.target.value) as 1 | 2 | 3 })}
                  >
                    <option value="1">Regular upkeep</option>
                    <option value="2">Needs extra attention</option>
                    <option value="3">Heavy build-up</option>
                  </NativeSelect>
                </FormField>
              </div>

              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <Label>Date & arrival window</Label>
                  <Input
                    type="date"
                    aria-label="Week starting"
                    className="max-w-44"
                    min={today()}
                    value={from}
                    onChange={(e) => e.target.value && setFrom(e.target.value)}
                  />
                </div>
                <div role="group" aria-label="Day" className="grid grid-cols-7 gap-1.5">
                  {(days ?? []).map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      aria-pressed={day === d.date}
                      disabled={!d.windows.length}
                      onClick={() => {
                        setDay(d.date);
                        setSlot(null);
                      }}
                      className={cn(
                        "flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-option border text-xs disabled:cursor-not-allowed disabled:opacity-40",
                        day === d.date
                          ? "border-2 border-green bg-green-tint"
                          : "border-line-strong",
                      )}
                    >
                      <span className="font-semibold text-ink">
                        {new Intl.DateTimeFormat("en-CA", {
                          timeZone: "UTC",
                          weekday: "short",
                          day: "numeric",
                        }).format(new Date(`${d.date}T12:00:00Z`))}
                      </span>
                      <span className="text-ink-muted">{d.windows.length || "Full"}</span>
                    </button>
                  ))}
                  {!days && (
                    <p className="col-span-7 text-sm text-ink-muted">Loading availability…</p>
                  )}
                </div>
                <div
                  role="group"
                  aria-label="Arrival window"
                  className="grid grid-cols-2 gap-2 sm:grid-cols-3"
                >
                  {windows.map((w) => (
                    <button
                      key={w.start}
                      type="button"
                      aria-pressed={slot === w.start}
                      onClick={() => setSlot(w.start)}
                      className={cn(
                        "min-h-11 cursor-pointer rounded-option border px-2 text-sm font-semibold text-ink",
                        slot === w.start
                          ? "border-2 border-green bg-green-tint"
                          : "border-line-strong",
                      )}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              </section>

              {quote && (
                <section aria-label="Price" className="rounded-card bg-ink p-5 text-on-ink">
                  <dl className="flex flex-col gap-1.5 text-sm">
                    {quote.rows.map((r) => (
                      <div key={r.label} className="flex justify-between">
                        <dt className="text-on-ink-muted">{r.label}</dt>
                        <dd>{formatCents(r.amountCents)}</dd>
                      </div>
                    ))}
                    <div className="flex justify-between">
                      <dt className="text-on-ink-muted">HST {quote.taxRateBps / 100}%</dt>
                      <dd>{formatCents(quote.taxCents)}</dd>
                    </div>
                    <div
                      className={cn(
                        "flex justify-between border-t border-ink-line pt-2 text-base font-bold",
                        override && "text-on-ink-muted line-through",
                      )}
                    >
                      <dt>Total</dt>
                      <dd>{formatCents(quote.totalCents)}</dd>
                    </div>
                    <p className="text-on-ink-muted">
                      About {(quote.durationMinutes / 60).toFixed(1)} h on site · team of{" "}
                      {quote.teamSize}
                    </p>
                  </dl>
                  {setup.canOverride && (
                    <div className="mt-4 flex flex-col gap-3 border-t border-ink-line pt-4">
                      <label className="flex items-center gap-2 font-semibold">
                        <Switch checked={override} onCheckedChange={setOverride} /> Override price
                      </label>
                      {override && (
                        <>
                          <label className="flex flex-col gap-1 text-sm">
                            Price before HST ($)
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              inputMode="decimal"
                              value={overrideDollars}
                              onChange={(e) => setOverrideDollars(e.target.value)}
                              placeholder={(quote.preTaxCents / 100).toFixed(2)}
                              className="text-ink"
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-sm">
                            Reason (recorded in the audit log)
                            <Textarea
                              rows={2}
                              value={reason}
                              onChange={(e) => setReason(e.target.value)}
                              maxLength={500}
                              className="text-ink"
                            />
                          </label>
                          {overrideCents !== null && !Number.isNaN(overrideCents) && (
                            <p className="text-lg font-bold text-sun">
                              New total{" "}
                              {formatCents(
                                overrideCents +
                                  Math.floor((overrideCents * quote.taxRateBps + 5000) / 10000),
                              )}{" "}
                              incl. HST
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </section>
              )}

              <FormField id="nb-notes" label="Notes for the team (optional)">
                <Textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={1000}
                />
              </FormField>
              <label className="flex items-center gap-2 text-[15px] text-ink">
                <Switch checked={emailClient} onCheckedChange={setEmailClient} /> Email the
                confirmation to the client
              </label>
            </>
          )}
          {error && (
            <p role="alert" className="font-medium text-coral">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={submit}
              disabled={!client || !slot || pending || (override && reason.trim().length < 5)}
            >
              {pending ? "Booking…" : "Create booking"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
