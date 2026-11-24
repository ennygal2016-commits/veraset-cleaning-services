import Link from "next/link";
import { Check, Minus } from "lucide-react";

import { site } from "@/lib/site";
import type { Comparison } from "@/lib/content/settings";
import type { ServiceDetail } from "@/server/services/content/catalog";
import { Button } from "@/components/ui/button";

import { Breadcrumbs } from "../breadcrumbs";

export function ServiceHero({
  service,
  pricePlaceholder,
}: {
  service: ServiceDetail;
  pricePlaceholder: string;
}) {
  const startsAt = service.customQuote
    ? "Custom quote"
    : service.startingPriceCents
      ? `$${Math.round(service.startingPriceCents / 100)}`
      : pricePlaceholder;
  const stats = [
    ["Starts at", startsAt],
    ["Typical time", service.hours ? `${service.hours.min}–${service.hours.max} hrs` : "Varies"],
    ["Team", `${service.teamSize} cleaner${service.teamSize === 1 ? "" : "s"}`],
  ];
  return (
    <section aria-labelledby="service-title" className="pt-8 pb-16 sm:pt-10 sm:pb-20">
      <div className="container-marketing grid grid-cols-1 items-center gap-12 lg:grid-cols-[1.15fr_1fr]">
        <div className="flex flex-col gap-6">
          <Breadcrumbs
            items={[
              { name: "Services", path: "/cleaning-services" },
              { name: service.name, path: `/cleaning-services/${service.slug}` },
            ]}
          />
          {service.eyebrow && <p className="eyebrow -mt-2 text-green">{service.eyebrow}</p>}
          <h1
            id="service-title"
            className="font-display text-[40px] leading-[1.04] font-bold text-ink sm:text-[64px]"
          >
            {service.heroTitle}
          </h1>
          {service.heroIntro && (
            <p className="max-w-xl text-lg leading-relaxed text-ink-2 sm:text-xl">
              {service.heroIntro}
            </p>
          )}
          <dl className="flex flex-wrap gap-x-8 gap-y-4 border-y border-line py-5">
            {stats.map(([label, value]) => (
              <div key={label} className="flex flex-col gap-1">
                <dt className="text-[13px] font-semibold tracking-[0.04em] text-ink-2 uppercase">
                  {label}
                </dt>
                <dd className="font-display text-[28px] leading-none font-bold text-ink">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link
                href={
                  service.customQuote || !service.bookableOnline
                    ? `/contact?service=${service.slug}`
                    : `/book?service=${service.slug}`
                }
                prefetch={service.customQuote || !service.bookableOnline ? undefined : false}
              >
                {service.customQuote || !service.bookableOnline
                  ? "Request a quote"
                  : "Get my instant price"}
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <a href={site.phone.href}>Call {site.phone.display}</a>
            </Button>
          </div>
        </div>
        <div
          aria-hidden
          className="relative aspect-[514/614] overflow-hidden rounded-card bg-sun-tint max-lg:hidden"
        >
          <div className="absolute -top-[13%] -right-[13%] aspect-square w-[54%] rounded-full bg-sun" />
          <div className="absolute top-[8%] left-[8%] aspect-square w-[36%] rotate-[-12deg] rounded-[28px] bg-green" />
          <p className="eyebrow absolute right-7 bottom-7 left-7 text-sun-ink">
            Photo slot — before / after
          </p>
        </div>
      </div>
    </section>
  );
}

export function RoomChecklist({ rooms }: { rooms: ServiceDetail["rooms"] }) {
  if (!rooms.length) return null;
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
      {rooms.map((r) => (
        <li key={r.room} className="rounded-card bg-ground p-7">
          <h3 className="mb-4 font-display text-[22px] font-bold text-ink">{r.room}</h3>
          <ul className="flex flex-col gap-3">
            {r.items.map((it) => (
              <li key={it} className="flex gap-3 text-[15px] leading-snug text-ink">
                <Check
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-green"
                  strokeWidth={2.5}
                />{" "}
                {it}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function AddOnList({
  addOns,
  pricePlaceholder,
}: {
  addOns: ServiceDetail["addOns"];
  pricePlaceholder: string;
}) {
  return (
    <ul className="flex flex-col gap-3">
      {addOns.map((a) => (
        <li
          key={a.name}
          className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-5 text-[16px] text-ink"
        >
          {a.name}
          <span className="font-semibold text-green-dark">
            +{a.priceCents ? `$${Math.round(a.priceCents / 100)}` : pricePlaceholder}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ComparisonTable({ comparison }: { comparison: Comparison }) {
  const mark = (yes: boolean) =>
    yes ? (
      <>
        <Check aria-hidden className="mx-auto size-4 text-green" strokeWidth={2.5} />
        <span className="sr-only">Included</span>
      </>
    ) : (
      <>
        <Minus aria-hidden className="mx-auto size-4 text-ink-muted" />
        <span className="sr-only">Not included</span>
      </>
    );
  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface">
      <table className="w-full text-[15px]">
        <caption className="sr-only">What a regular clean and a deep clean include</caption>
        <thead className="bg-ink text-on-ink">
          <tr>
            <th scope="col" className="px-5 py-4 text-left font-semibold">
              Task
            </th>
            <th scope="col" className="w-24 px-3 py-4 text-center font-semibold">
              Regular
            </th>
            <th scope="col" className="w-24 px-3 py-4 text-center font-semibold text-sun">
              Deep
            </th>
          </tr>
        </thead>
        <tbody>
          {comparison.rows.map((r) => (
            <tr key={r.task} className="border-t border-line">
              <th scope="row" className="px-5 py-3.5 text-left font-normal text-ink">
                {r.task}
              </th>
              <td className="px-3 py-3.5 text-center">{mark(r.regular)}</td>
              <td className="px-3 py-3.5 text-center">{mark(r.deep)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
