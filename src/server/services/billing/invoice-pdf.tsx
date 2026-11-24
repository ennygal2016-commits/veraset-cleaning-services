/**
 * Invoice PDF (react-pdf): logo, company + HST number, bill-to, lines, discount, HST, total, payments,
 * credit notes and balance. Built-in Helvetica keeps it dependency-free; colours from BRAND.
 * Callers authorise first (portal scope, admin invoices.view, or a signed pay link).
 */
import "server-only";

import {
  Circle,
  Document,
  Page,
  Path,
  StyleSheet,
  Svg,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";

import { BRAND } from "@/lib/brand";
import { balanceOf } from "@/lib/billing/invoice-math";
import { formatCents } from "@/lib/money";
import { db } from "@/server/db";

import { COUNTED } from "./payments";

const s = StyleSheet.create({
  page: { padding: 44, fontFamily: "Helvetica", fontSize: 10, color: BRAND.ink },
  row: { flexDirection: "row", justifyContent: "space-between" },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  brand: { fontSize: 18, fontFamily: "Helvetica-Bold", color: BRAND.ink },
  h1: { fontSize: 22, fontFamily: "Helvetica-Bold" },
  muted: { color: BRAND.muted },
  label: {
    fontSize: 8,
    color: BRAND.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  th: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: BRAND.line,
    paddingBottom: 6,
    marginTop: 24,
    fontFamily: "Helvetica-Bold",
  },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: BRAND.line, paddingVertical: 7 },
  desc: { flex: 1, paddingRight: 8 },
  num: { width: 70, textAlign: "right" },
  totals: { marginTop: 14, marginLeft: "auto", width: 240 },
  tl: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  grand: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
    marginTop: 4,
    borderTopWidth: 1,
    borderColor: BRAND.ink,
    fontFamily: "Helvetica-Bold",
    fontSize: 12,
  },
  stamp: {
    marginTop: 6,
    alignSelf: "flex-end",
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 4,
    fontFamily: "Helvetica-Bold",
    fontSize: 9,
  },
  footer: {
    position: "absolute",
    bottom: 32,
    left: 44,
    right: 44,
    fontSize: 8,
    color: BRAND.muted,
    textAlign: "center",
  },
});

const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(d);
const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(d);
const METHOD: Record<string, string> = {
  CARD: "Card",
  INTERAC: "Interac e-Transfer",
  CHEQUE: "Cheque",
  CASH: "Cash",
  ACCOUNT_CREDIT: "Account credit",
  GIFT_CARD: "Gift card",
};
type Company = {
  name?: string;
  phone?: string;
  email?: string;
  hstNumber?: string;
  addressLine?: string;
};

async function load(invoiceId: string) {
  return db.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      lines: { orderBy: { sortOrder: "asc" } },
      payments: {
        where: { status: { in: COUNTED } },
        orderBy: { receivedAt: "asc" },
        include: { refunds: { where: { status: "SUCCEEDED" } } },
      },
      creditNotes: { where: { status: "APPLIED" }, orderBy: { createdAt: "asc" } },
      client: {
        select: {
          displayName: true,
          companyName: true,
          billingLine1: true,
          billingLine2: true,
          billingCity: true,
          billingProvince: true,
          billingPostalCode: true,
          email: true,
        },
      },
    },
  });
}
type PdfInvoice = NonNullable<Awaited<ReturnType<typeof load>>>;

function Mark() {
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24">
      <Path
        d="M4 0h16a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z"
        fill={BRAND.green}
      />
      <Path d="M12 4l1.7 4.9 4.8 1.3-4.8 1.7L12 16.8l-1.7-4.9-4.8-1.7 4.8-1.3z" fill={BRAND.sun} />
      <Circle cx="17.6" cy="17.6" r="1.7" fill={BRAND.sun} />
    </Svg>
  );
}

function InvoiceDocument({ invoice, company }: { invoice: PdfInvoice; company: Company }) {
  // Anonymised clients keep a bill-to snapshot on their invoices (tax records); it wins over the scrubbed client.
  const snap = invoice.billTo as {
    name?: string;
    line1?: string | null;
    line2?: string | null;
    city?: string | null;
    province?: string;
    postalCode?: string | null;
    email?: string | null;
  } | null;
  const c = snap
    ? {
        companyName: null,
        displayName: snap.name ?? invoice.client.displayName,
        billingLine1: snap.line1 ?? null,
        billingLine2: snap.line2 ?? null,
        billingCity: snap.city ?? null,
        billingProvince: snap.province ?? "ON",
        billingPostalCode: snap.postalCode ?? null,
        email: snap.email ?? null,
      }
    : invoice.client;
  const balance = ["VOID", "REFUNDED"].includes(invoice.status) ? 0 : balanceOf(invoice);
  const stamp =
    invoice.status === "PAID"
      ? { text: "PAID", bg: BRAND.green }
      : invoice.status === "VOID"
        ? { text: "VOID", bg: BRAND.muted }
        : invoice.status === "OVERDUE"
          ? { text: "OVERDUE", bg: BRAND.coral }
          : null;
  return (
    <Document title={`Invoice ${invoice.number}`} author={company.name ?? "Brightnest"}>
      <Page size="LETTER" style={s.page}>
        <View style={s.row}>
          <View>
            <View style={s.brandRow}>
              <Mark />
              <Text style={s.brand}>{company.name ?? "Brightnest Cleaning"}</Text>
            </View>
            {company.addressLine && <Text style={s.muted}>{company.addressLine}</Text>}
            <Text style={s.muted}>
              {[company.phone, company.email].filter(Boolean).join("  ·  ")}
            </Text>
            <Text style={s.muted}>HST # {invoice.hstNumber ?? company.hstNumber ?? "[—]"}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={s.h1}>Invoice</Text>
            <Text>{invoice.number}</Text>
            {stamp && (
              <Text style={[s.stamp, { backgroundColor: stamp.bg, color: "white" }]}>
                {stamp.text}
              </Text>
            )}
          </View>
        </View>

        <View style={[s.row, { marginTop: 28 }]}>
          <View>
            <Text style={s.label}>Bill to</Text>
            <Text>{c.companyName ?? c.displayName}</Text>
            {c.billingLine1 && (
              <Text>{[c.billingLine1, c.billingLine2].filter(Boolean).join(", ")}</Text>
            )}
            {c.billingCity && (
              <Text>{`${c.billingCity}, ${c.billingProvince} ${c.billingPostalCode ?? ""}`}</Text>
            )}
            {c.email && <Text style={s.muted}>{c.email}</Text>}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={s.label}>Issued</Text>
            <Text>{day(invoice.issueDate)}</Text>
            <Text style={[s.label, { marginTop: 8 }]}>Due</Text>
            <Text>{day(invoice.dueDate)}</Text>
            {invoice.periodStart && invoice.periodEnd && (
              <>
                <Text style={[s.label, { marginTop: 8 }]}>Service period</Text>
                <Text>{`${day(invoice.periodStart)} – ${day(invoice.periodEnd)}`}</Text>
              </>
            )}
          </View>
        </View>

        <View style={s.th}>
          <Text style={s.desc}>Description</Text>
          <Text style={s.num}>Qty</Text>
          <Text style={s.num}>Unit</Text>
          <Text style={s.num}>Amount</Text>
        </View>
        {invoice.lines.map((l) => (
          <View key={l.id} style={s.tr} wrap={false}>
            <Text style={s.desc}>
              {l.description}
              {l.taxable ? "" : "  (no HST)"}
            </Text>
            <Text style={s.num}>{l.quantity}</Text>
            <Text style={s.num}>{formatCents(l.unitPriceCents)}</Text>
            <Text style={s.num}>{formatCents(l.totalCents)}</Text>
          </View>
        ))}

        <View style={s.totals} wrap={false}>
          <View style={s.tl}>
            <Text>Subtotal</Text>
            <Text>{formatCents(invoice.subtotalCents)}</Text>
          </View>
          {invoice.discountCents > 0 && (
            <View style={s.tl}>
              <Text>Discount</Text>
              <Text>{formatCents(-invoice.discountCents)}</Text>
            </View>
          )}
          <View style={s.tl}>
            <Text>{`HST ${invoice.taxRateBps / 100}%`}</Text>
            <Text>{formatCents(invoice.taxCents)}</Text>
          </View>
          <View style={s.grand}>
            <Text>Total (CAD)</Text>
            <Text>{formatCents(invoice.totalCents)}</Text>
          </View>
          {invoice.payments.map((p) => {
            const refunded = p.refunds.reduce((r, x) => r + x.amountCents, 0);
            return (
              <View key={p.id} style={s.tl}>
                <Text
                  style={s.muted}
                >{`${METHOD[p.method] ?? p.method} ${when(p.receivedAt ?? p.createdAt)}${refunded ? ` (refunded ${formatCents(refunded)})` : ""}`}</Text>
                <Text>{formatCents(-(p.amountCents - refunded))}</Text>
              </View>
            );
          })}
          {invoice.creditNotes.map((cn) => (
            <View key={cn.id} style={s.tl}>
              <Text style={s.muted}>{`Credit note ${cn.number}`}</Text>
              <Text>{formatCents(-(cn.amountCents + cn.taxCents))}</Text>
            </View>
          ))}
          <View style={[s.tl, { fontFamily: "Helvetica-Bold", fontSize: 11 }]}>
            <Text>Balance due</Text>
            <Text>{formatCents(balance)}</Text>
          </View>
        </View>
        {invoice.notes && <Text style={{ marginTop: 24 }}>{invoice.notes}</Text>}
        <Text style={s.footer} fixed>
          {`Thank you for choosing ${company.name ?? "Brightnest"}. Pay online with the link in your email or in your account. Interac e-Transfer: ${company.email ?? "see your account"}. Questions: ${company.phone ?? ""}`}
        </Text>
      </Page>
    </Document>
  );
}

/** PDF bytes for an invoice (null when it doesn't exist). */
export async function renderInvoicePdf(
  invoiceId: string,
): Promise<{ number: string; pdf: Buffer } | null> {
  const [invoice, company] = await Promise.all([
    load(invoiceId),
    db.setting.findUnique({ where: { key: "company.profile" } }),
  ]);
  if (!invoice) return null;
  return {
    number: invoice.number,
    pdf: await renderToBuffer(
      <InvoiceDocument invoice={invoice} company={(company?.value ?? {}) as Company} />,
    ),
  };
}

export function pdfResponse(
  r: { number: string; pdf: Buffer },
  disposition: "attachment" | "inline" = "attachment",
) {
  return new Response(new Uint8Array(r.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="brightnest-${r.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
