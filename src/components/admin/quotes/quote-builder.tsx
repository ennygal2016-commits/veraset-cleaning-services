"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Download, Save, Send } from "lucide-react";
import { toast } from "sonner";

import { formatCents } from "@/lib/money";
import { quoteTotals } from "@/lib/quote-math";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { QuoteCatalog } from "@/server/services/crm/quotes";
import { reviseQuoteAction, saveQuoteAction, sendQuoteAction } from "@/server/actions/crm";

import { nativeSelectClass as sel } from "../leads/native-select";
import { QuoteLines, newKey, toCents, type EditorLine } from "./quote-lines";

export type BuilderQuote = {
  id: string;
  status: string;
  title: string;
  frequency: string;
  startDate: string;
  windowStartMinute: number | null;
  expiresOn: string;
  notes: string;
  terms: string;
  internalNotes: string;
  discountCents: number;
  discountBps: number | null;
  lines: {
    serviceId: string | null;
    addOnId: string | null;
    room: string | null;
    description: string;
    quantity: number;
    unitPriceCents: number;
    isOptional: boolean;
    isSelected: boolean;
  }[];
};

const FREQS = [
  ["ONE_TIME", "One-time"],
  ["WEEKLY", "Weekly"],
  ["BIWEEKLY", "Every 2 weeks"],
  ["EVERY_4_WEEKS", "Every 4 weeks"],
  ["MONTHLY", "Monthly"],
] as const;
const TIMES = Array.from({ length: 23 }, (_, i) => 420 + i * 30); // 7:00 – 18:00
const hhmm = (m: number) =>
  new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, 0, 1, 0, m)),
  );

function Field({
  label,
  children,
  className,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
  hint?: string;
}) {
  return (
    <label className={`flex flex-col gap-1 text-sm font-semibold text-ink-2 ${className ?? ""}`}>
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-ink-muted">{hint}</span>}
    </label>
  );
}

export function QuoteBuilder({
  quote,
  catalog,
  canEdit,
  sendTo,
}: {
  quote: BuilderQuote;
  catalog: QuoteCatalog;
  canEdit: boolean;
  sendTo: string | null;
}) {
  const router = useRouter();
  const readOnly = !canEdit || quote.status !== "DRAFT";
  const [v, setV] = React.useState({
    title: quote.title,
    frequency: quote.frequency,
    startDate: quote.startDate,
    windowStartMinute: quote.windowStartMinute != null ? String(quote.windowStartMinute) : "540",
    expiresOn: quote.expiresOn,
    notes: quote.notes,
    terms: quote.terms,
    internalNotes: quote.internalNotes,
    discountMode: quote.discountBps ? "percent" : quote.discountCents ? "amount" : "none",
    discountValue: quote.discountBps
      ? String(quote.discountBps / 100)
      : quote.discountCents
        ? (quote.discountCents / 100).toFixed(2)
        : "",
  });
  const [lines, setLines] = React.useState<EditorLine[]>(() =>
    quote.lines.map((l) => ({
      key: newKey(),
      serviceId: l.serviceId,
      addOnId: l.addOnId,
      room: l.room ?? "",
      description: l.description,
      quantity: l.quantity,
      unitPrice: (l.unitPriceCents / 100).toFixed(2),
      isOptional: l.isOptional,
    })),
  );
  const [dirty, setDirty] = React.useState(false);
  const [pending, start] = React.useTransition();
  const set =
    (k: keyof typeof v) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      setV((s) => ({ ...s, [k]: e.target.value }));
      setDirty(true);
    };

  const discount =
    v.discountMode === "percent"
      ? { discountBps: Math.round((Number(v.discountValue) || 0) * 100) }
      : v.discountMode === "amount"
        ? { discountCents: toCents(v.discountValue) }
        : {};
  const math = lines.map((l) => ({
    quantity: l.quantity,
    unitPriceCents: toCents(l.unitPrice),
    isOptional: l.isOptional,
    isSelected: false,
  }));
  const t = quoteTotals(math, discount, catalog.taxRateBps);
  const withAll = quoteTotals(
    math.map((l) => ({ ...l, isSelected: true })),
    discount,
    catalog.taxRateBps,
  );

  const payload = () => ({
    ...v,
    frequency: v.frequency as "ONE_TIME",
    windowStartMinute: Number(v.windowStartMinute),
    discountMode: v.discountMode as "none",
    discountValue: Number(v.discountValue) || 0,
    lines: lines.map((l) => ({
      serviceId: l.serviceId,
      addOnId: l.addOnId,
      room: l.room,
      description: l.description,
      quantity: l.quantity,
      unitPriceCents: toCents(l.unitPrice),
      isOptional: l.isOptional,
    })),
  });
  const save = async () => {
    const r = await saveQuoteAction(quote.id, payload());
    if (!r.ok) toast.error(r.error);
    else setDirty(false);
    return r.ok;
  };

  return (
    <form
      className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          if (!(await save())) return;
          toast.success("Draft saved");
          router.refresh();
        });
      }}
      onChange={() => setDirty(true)}
    >
      <div className="flex flex-col gap-6">
        <section
          className="grid gap-4 rounded-card-admin border border-line bg-surface p-5 sm:grid-cols-2"
          aria-label="Quote details"
        >
          <Field label="Title" className="sm:col-span-2">
            <input className={sel} value={v.title} readOnly={readOnly} onChange={set("title")} />
          </Field>
          <Field label="Frequency">
            <select
              className={sel}
              value={v.frequency}
              disabled={readOnly}
              onChange={set("frequency")}
            >
              {FREQS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Valid until">
            <input
              type="date"
              className={sel}
              value={v.expiresOn}
              readOnly={readOnly}
              onChange={set("expiresOn")}
            />
          </Field>
          <Field
            label="First visit"
            hint="Jobs are created from this date when the client accepts."
          >
            <input
              type="date"
              className={sel}
              value={v.startDate}
              readOnly={readOnly}
              onChange={set("startDate")}
            />
          </Field>
          <Field label="Arrival window starts">
            <select
              className={sel}
              value={v.windowStartMinute}
              disabled={readOnly}
              onChange={set("windowStartMinute")}
            >
              {TIMES.map((m) => (
                <option key={m} value={m}>
                  {hhmm(m)} – {hhmm(m + 120)}
                </option>
              ))}
            </select>
          </Field>
        </section>
        <section
          className="rounded-card-admin border border-line bg-surface p-5"
          aria-labelledby="lines-h"
        >
          <h2 id="lines-h" className="mb-3 font-display text-lg font-bold text-ink">
            Line items
          </h2>
          <QuoteLines
            lines={lines}
            onChange={(l) => {
              setLines(l);
              setDirty(true);
            }}
            catalog={catalog}
            readOnly={readOnly}
          />
        </section>
        <section
          className="grid gap-4 rounded-card-admin border border-line bg-surface p-5"
          aria-label="Notes and terms"
        >
          <Field label="Scope notes (shown to the client)">
            <Textarea rows={3} value={v.notes} readOnly={readOnly} onChange={set("notes")} />
          </Field>
          <Field label="Terms">
            <Textarea rows={4} value={v.terms} readOnly={readOnly} onChange={set("terms")} />
          </Field>
          <Field label="Internal notes (office only)">
            <Textarea
              rows={2}
              value={v.internalNotes}
              readOnly={readOnly}
              onChange={set("internalNotes")}
              className="bg-sun-tint/40"
            />
          </Field>
        </section>
      </div>

      <aside
        className="flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5 xl:sticky xl:top-24"
        aria-label="Totals and actions"
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Discount">
            <select
              className={sel}
              value={v.discountMode}
              disabled={readOnly}
              onChange={set("discountMode")}
            >
              <option value="none">None</option>
              <option value="amount">$ amount</option>
              <option value="percent">% of subtotal</option>
            </select>
          </Field>
          {v.discountMode !== "none" && (
            <Field label={v.discountMode === "percent" ? "Percent" : "Amount ($)"}>
              <input
                className={sel}
                inputMode="decimal"
                value={v.discountValue}
                readOnly={readOnly}
                onChange={set("discountValue")}
              />
            </Field>
          )}
        </div>
        <dl className="flex flex-col gap-1.5 text-[15px]" aria-live="polite">
          <div className="flex justify-between">
            <dt className="text-ink-2">Subtotal</dt>
            <dd className="tabular-nums">{formatCents(t.subtotalCents)}</dd>
          </div>
          {t.discountCents > 0 && (
            <div className="flex justify-between">
              <dt className="text-ink-2">Discount</dt>
              <dd className="tabular-nums">{formatCents(-t.discountCents)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-ink-2">HST ({catalog.taxRateBps / 100}%)</dt>
            <dd className="tabular-nums">{formatCents(t.taxCents)}</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-2 text-lg font-bold">
            <dt>Total{v.frequency !== "ONE_TIME" ? " / visit" : ""}</dt>
            <dd className="tabular-nums" data-total>
              {formatCents(t.totalCents)}
            </dd>
          </div>
          {withAll.totalCents !== t.totalCents && (
            <div className="flex justify-between text-sm text-ink-muted">
              <dt>With all optional items</dt>
              <dd className="tabular-nums">{formatCents(withAll.totalCents)}</dd>
            </div>
          )}
        </dl>
        {!readOnly && (
          <div className="flex flex-col gap-2">
            <Button type="submit" variant="secondary" disabled={pending}>
              <Save aria-hidden /> {dirty ? "Save draft" : "Saved"}
            </Button>
            <Button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  if (!(await save())) return;
                  const r = await sendQuoteAction(quote.id);
                  if (!r.ok) return void toast.error(r.error);
                  toast.success(`Quote sent to ${r.emailedTo}`);
                  router.refresh();
                })
              }
            >
              <Send aria-hidden /> Send to {sendTo ?? "client"}
            </Button>
          </div>
        )}
        {canEdit &&
          quote.status !== "DRAFT" &&
          quote.status !== "ACCEPTED" &&
          quote.status !== "SUPERSEDED" && (
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await reviseQuoteAction(quote.id);
                  if (!r.ok) return void toast.error(r.error);
                  router.push(`/admin/leads/quotes/${r.quoteId}`);
                })
              }
            >
              <Copy aria-hidden /> Revise (new version)
            </Button>
          )}
        <a
          href={`/admin/leads/quotes/${quote.id}/pdf`}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-pill border border-line-strong px-4 text-[15px] font-semibold text-ink hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
        >
          <Download aria-hidden className="size-4" /> Download PDF
        </a>
      </aside>
    </form>
  );
}
