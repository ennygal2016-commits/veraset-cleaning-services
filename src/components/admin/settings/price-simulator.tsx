"use client";

import * as React from "react";

import { inputClass, labelClass, primaryBtn } from "@/components/admin/marketing/ui";
import { BOOKING_FREQUENCIES, HOME_TYPES, SIZE_BANDS } from "@/lib/booking";
import { simulateAction } from "@/server/actions/settings";

type Svc = { slug: string; name: string; addOns: { slug: string; name: string }[] };
type Line = { kind: string; key: string; label: string; amountCents: number };
type Out =
  | {
      ok: true;
      service: string;
      zone: string | null;
      quote: {
        lines: Line[];
        subtotalCents: number;
        surchargeCents: number;
        discountCents: number;
        taxCents: number;
        totalCents: number;
        recurringTotalCents: number | null;
        taxRateBps: number;
        durationMinutes: number;
        teamSize: number;
        labourMinutes: number;
      };
    }
  | { ok: false; error: string };

const money = (c: number) =>
  `${c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Runs the real quote() with any inputs (and any service date, to preview scheduled price changes). */
export function PriceSimulator({ services, today }: { services: Svc[]; today: string }) {
  const [pending, start] = React.useTransition();
  const [out, setOut] = React.useState<Out | null>(null);
  const [f, setF] = React.useState({
    serviceSlug: services[0]?.slug ?? "",
    propertyType: "HOUSE",
    sizeBand: "SQFT_1000_1499",
    bedrooms: 2,
    bathrooms: 1,
    addOnSlugs: [] as string[],
    dirtiness: 1,
    hasPets: false,
    frequency: "ONE_TIME",
    date: today,
    time: "09:00",
    postalCode: "",
    promoCode: "",
  });
  const set = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));
  const svc = services.find((s) => s.slug === f.serviceSlug);

  const run = (e?: React.FormEvent) => {
    e?.preventDefault();
    start(async () => {
      // Service date + time in Toronto → the engine prices by the version in force then.
      const offset =
        new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/Toronto",
          timeZoneName: "longOffset",
        })
          .formatToParts(new Date(`${f.date}T12:00:00Z`))
          .find((p) => p.type === "timeZoneName")
          ?.value.replace("GMT", "") || "-05:00";
      const r = await simulateAction({
        serviceSlug: f.serviceSlug,
        propertyType: f.propertyType as "HOUSE",
        sizeBand: f.sizeBand as "UNDER_1000",
        bedrooms: f.bedrooms,
        bathrooms: f.bathrooms,
        addOnSlugs: f.addOnSlugs.filter((a) => svc?.addOns.some((x) => x.slug === a)),
        dirtiness: f.dirtiness as 1,
        hasPets: f.hasPets,
        frequency: f.frequency as "ONE_TIME",
        windowStart: new Date(`${f.date}T${f.time}:00${offset}`),
        postalCode: f.postalCode || undefined,
        promoCode: f.promoCode || undefined,
      });
      setOut(r as Out);
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
      <form
        onSubmit={run}
        aria-label="Simulator inputs"
        className="grid gap-3 rounded-card-admin border border-line bg-surface p-5 sm:grid-cols-2"
      >
        <label className={labelClass}>
          Service
          <select
            className={inputClass}
            value={f.serviceSlug}
            onChange={(e) => set({ serviceSlug: e.target.value, addOnSlugs: [] })}
          >
            {services.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Frequency
          <select
            className={inputClass}
            value={f.frequency}
            onChange={(e) => set({ frequency: e.target.value })}
          >
            {BOOKING_FREQUENCIES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Home type
          <select
            className={inputClass}
            value={f.propertyType}
            onChange={(e) => set({ propertyType: e.target.value })}
          >
            {HOME_TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Size
          <select
            className={inputClass}
            value={f.sizeBand}
            onChange={(e) => set({ sizeBand: e.target.value })}
          >
            {SIZE_BANDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Bedrooms
          <input
            type="number"
            min={0}
            max={8}
            className={inputClass}
            value={f.bedrooms}
            onChange={(e) => set({ bedrooms: Number(e.target.value) })}
          />
        </label>
        <label className={labelClass}>
          Bathrooms
          <input
            type="number"
            min={1}
            max={6}
            className={inputClass}
            value={f.bathrooms}
            onChange={(e) => set({ bathrooms: Number(e.target.value) })}
          />
        </label>
        <label className={labelClass}>
          Dirtiness
          <select
            className={inputClass}
            value={f.dirtiness}
            onChange={(e) => set({ dirtiness: Number(e.target.value) })}
          >
            <option value={1}>1 — regular</option>
            <option value={2}>2 — needs extra</option>
            <option value={3}>3 — very dirty</option>
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 self-end text-sm font-semibold text-ink">
          <input
            type="checkbox"
            className="size-5 accent-green"
            checked={f.hasPets}
            onChange={(e) => set({ hasPets: e.target.checked })}
          />
          Pets in the home
        </label>
        <label className={labelClass}>
          Service date
          <input
            type="date"
            className={inputClass}
            value={f.date}
            onChange={(e) => set({ date: e.target.value })}
            required
          />
        </label>
        <label className={labelClass}>
          Arrival
          <input
            type="time"
            className={inputClass}
            value={f.time}
            onChange={(e) => set({ time: e.target.value })}
            required
          />
        </label>
        <label className={labelClass}>
          Postal code
          <input
            className={inputClass}
            value={f.postalCode}
            onChange={(e) => set({ postalCode: e.target.value })}
            placeholder="Zone surcharge, optional"
          />
        </label>
        <label className={labelClass}>
          Promo code
          <input
            className={inputClass}
            value={f.promoCode}
            onChange={(e) => set({ promoCode: e.target.value })}
          />
        </label>
        {svc && svc.addOns.length > 0 && (
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-semibold text-ink-2">Add-ons</legend>
            <div className="flex flex-wrap gap-x-5">
              {svc.addOns.map((a) => (
                <label
                  key={a.slug}
                  className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink"
                >
                  <input
                    type="checkbox"
                    className="size-5 accent-green"
                    checked={f.addOnSlugs.includes(a.slug)}
                    onChange={(e) =>
                      set({
                        addOnSlugs: e.target.checked
                          ? [...f.addOnSlugs, a.slug]
                          : f.addOnSlugs.filter((x) => x !== a.slug),
                      })
                    }
                  />
                  {a.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="sm:col-span-2">
          <button type="submit" className={primaryBtn} disabled={pending}>
            {pending ? "Pricing…" : "Calculate price"}
          </button>
        </div>
      </form>
      <section
        aria-labelledby="sim-out"
        aria-live="polite"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5"
      >
        <h2 id="sim-out" className="font-display text-lg font-bold text-ink">
          Quote
        </h2>
        {!out && <p className="text-ink-2">Pick the inputs and calculate.</p>}
        {out && !out.ok && (
          <p role="alert" className="font-semibold text-coral">
            {out.error}
          </p>
        )}
        {out?.ok && (
          <>
            <table className="w-full text-[15px]" data-testid="sim-lines">
              <caption className="sr-only">Price breakdown</caption>
              <tbody>
                {out.quote.lines.map((l) => (
                  <tr key={l.key} className="border-b border-line" data-line={l.kind}>
                    <th scope="row" className="py-2 pr-2 text-left font-normal text-ink">
                      {l.label}
                    </th>
                    <td className="py-2 text-right tabular-nums">{money(l.amountCents)}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" className="py-2 pr-2 text-left font-normal text-ink-2">
                    HST ({out.quote.taxRateBps / 100}%)
                  </th>
                  <td className="py-2 text-right tabular-nums">{money(out.quote.taxCents)}</td>
                </tr>
                <tr className="border-t-2 border-ink">
                  <th scope="row" className="py-2 pr-2 text-left font-bold text-ink">
                    Total
                  </th>
                  <td
                    className="py-2 text-right font-display text-xl font-bold tabular-nums"
                    data-testid="sim-total"
                    data-value={out.quote.totalCents}
                  >
                    {money(out.quote.totalCents)}
                  </td>
                </tr>
              </tbody>
            </table>
            {out.quote.recurringTotalCents !== null && (
              <p className="text-ink-2">
                Later visits:{" "}
                <strong className="text-ink">{money(out.quote.recurringTotalCents)}</strong>
              </p>
            )}
            <p className="text-sm text-ink-2">
              {out.quote.teamSize} cleaners · about {Math.round(out.quote.durationMinutes / 6) / 10}{" "}
              h on site · {Math.round(out.quote.labourMinutes / 6) / 10} labour hours
              {out.zone ? ` · ${out.zone}` : ""}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
