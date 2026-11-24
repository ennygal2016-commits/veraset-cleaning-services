/** Branded quote PDF (react-pdf). Internal notes are never included. */
import "server-only";

import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

import { BRAND } from "@/lib/brand";
import { formatCents } from "@/lib/money";
import { quoteLabel } from "@/lib/quote-math";
import { db } from "@/server/db";

const s = StyleSheet.create({
  page: { padding: 44, fontFamily: "Helvetica", fontSize: 10, color: BRAND.ink },
  band: {
    height: 6,
    backgroundColor: BRAND.green,
    marginHorizontal: -44,
    marginTop: -44,
    marginBottom: 32,
  },
  row: { flexDirection: "row", justifyContent: "space-between" },
  brand: { fontSize: 20, fontFamily: "Helvetica-Bold", color: BRAND.green },
  h1: { fontSize: 22, fontFamily: "Helvetica-Bold" },
  title: { fontSize: 14, fontFamily: "Helvetica-Bold", marginTop: 24 },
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
    marginTop: 18,
    fontFamily: "Helvetica-Bold",
  },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: BRAND.line, paddingVertical: 7 },
  desc: { flex: 1, paddingRight: 8 },
  qty: { width: 40, textAlign: "right" },
  num: { width: 70, textAlign: "right" },
  totals: { marginTop: 14, marginLeft: "auto", width: 230 },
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
  para: { marginTop: 4, lineHeight: 1.5, color: BRAND.muted },
  sign: { marginTop: 28, padding: 12, borderWidth: 1, borderColor: BRAND.line, borderRadius: 6 },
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
    timeZone: "America/Toronto",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(d);
const FREQ: Record<string, string> = {
  ONE_TIME: "One-time",
  WEEKLY: "Weekly",
  BIWEEKLY: "Every 2 weeks",
  EVERY_4_WEEKS: "Every 4 weeks",
  MONTHLY: "Monthly",
  CUSTOM: "Custom",
};
type Company = { name?: string; phone?: string; email?: string; hstNumber?: string };

async function load(id: string) {
  return db.quote.findUnique({
    where: { id },
    include: {
      lines: { orderBy: { sortOrder: "asc" } },
      client: { select: { displayName: true, companyName: true, email: true } },
      lead: {
        select: {
          firstName: true,
          lastName: true,
          companyName: true,
          email: true,
          addressLine1: true,
          city: true,
          postalCode: true,
        },
      },
      property: { select: { line1: true, city: true, postalCode: true } },
    },
  });
}
type PdfQuote = NonNullable<Awaited<ReturnType<typeof load>>>;

function QuoteDocument({ q, company }: { q: PdfQuote; company: Company }) {
  const decided = q.status === "ACCEPTED";
  const lines = decided ? q.lines.filter((l) => !l.isOptional || l.isSelected) : q.lines;
  const to =
    q.client?.companyName ??
    q.client?.displayName ??
    (q.lead
      ? (q.lead.companyName ?? [q.lead.firstName, q.lead.lastName].filter(Boolean).join(" "))
      : "");
  const address = q.property
    ? `${q.property.line1}, ${q.property.city} ${q.property.postalCode}`
    : q.lead?.addressLine1
      ? `${q.lead.addressLine1}, ${q.lead.city ?? ""} ${q.lead.postalCode ?? ""}`
      : null;
  return (
    <Document title={`Quote ${quoteLabel(q)}`} author={company.name ?? "Veraset"}>
      <Page size="LETTER" style={s.page}>
        <View style={s.band} fixed />
        <View style={s.row}>
          <View>
            <Text style={s.brand}>{company.name ?? "Veraset Cleaning Services"}</Text>
            <Text style={s.muted}>
              {[company.phone, company.email].filter(Boolean).join("  ·  ")}
            </Text>
            {company.hstNumber && <Text style={s.muted}>HST # {company.hstNumber}</Text>}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={s.h1}>Quote</Text>
            <Text>{quoteLabel(q)}</Text>
            <Text style={s.muted}>Issued {day(q.sentAt ?? q.createdAt)}</Text>
            {q.expiresAt && <Text style={s.muted}>Valid until {day(q.expiresAt)}</Text>}
          </View>
        </View>

        <View style={[s.row, { marginTop: 24 }]}>
          <View>
            <Text style={s.label}>Prepared for</Text>
            <Text>{to}</Text>
            {address && <Text>{address}</Text>}
            {(q.client?.email ?? q.lead?.email) && (
              <Text style={s.muted}>{q.client?.email ?? q.lead?.email}</Text>
            )}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={s.label}>Frequency</Text>
            <Text>{FREQ[q.frequency]}</Text>
            {q.startDate && (
              <Text style={s.muted}>
                First visit {day(new Date(`${q.startDate.toISOString().slice(0, 10)}T17:00:00Z`))}
              </Text>
            )}
          </View>
        </View>

        <Text style={s.title}>{q.title}</Text>
        {q.notes && <Text style={s.para}>{q.notes}</Text>}

        <View style={s.th}>
          <Text style={s.desc}>Item</Text>
          <Text style={s.qty}>Qty</Text>
          <Text style={s.num}>Unit</Text>
          <Text style={s.num}>Amount</Text>
        </View>
        {lines.map((l) => (
          <View key={l.id} style={s.tr} wrap={false}>
            <Text
              style={s.desc}
            >{`${l.room ? `${l.room}: ` : ""}${l.description}${l.isOptional ? "  (optional)" : ""}`}</Text>
            <Text style={s.qty}>{l.quantity}</Text>
            <Text style={s.num}>{formatCents(l.unitPriceCents)}</Text>
            <Text style={s.num}>{formatCents(l.totalCents)}</Text>
          </View>
        ))}
        <View style={s.totals}>
          <View style={s.tl}>
            <Text>Subtotal{decided ? "" : " (required items)"}</Text>
            <Text>{formatCents(q.subtotalCents)}</Text>
          </View>
          {q.discountCents > 0 && (
            <View style={s.tl}>
              <Text>Discount{q.discountBps ? ` (${q.discountBps / 100}%)` : ""}</Text>
              <Text>{formatCents(-q.discountCents)}</Text>
            </View>
          )}
          <View style={s.tl}>
            <Text>HST</Text>
            <Text>{formatCents(q.taxCents)}</Text>
          </View>
          <View style={s.grand}>
            <Text>Total{q.frequency !== "ONE_TIME" ? " per visit" : ""}</Text>
            <Text>{formatCents(q.totalCents)}</Text>
          </View>
        </View>

        {q.terms && (
          <View style={{ marginTop: 20 }}>
            <Text style={s.label}>Terms</Text>
            <Text style={s.para}>{q.terms}</Text>
          </View>
        )}
        <View style={s.sign}>
          {decided && q.signedAt ? (
            <Text>{`Accepted and e-signed by ${q.signatureName} on ${day(q.signedAt)} (IP ${q.signatureIp ?? "n/a"}).`}</Text>
          ) : (
            <Text style={s.muted}>
              Accept and e-sign online in your Veraset account (Quotes). Optional items can be added
              when you sign.
            </Text>
          )}
        </View>
        <Text
          style={s.footer}
          fixed
          render={({ pageNumber, totalPages }) =>
            `${company.name ?? "Veraset Cleaning Services"} · ${quoteLabel(q)} · page ${pageNumber} of ${totalPages}`
          }
        />
      </Page>
    </Document>
  );
}

export async function renderQuotePdf(
  id: string,
): Promise<{ pdf: Buffer; filename: string } | null> {
  const q = await load(id);
  if (!q) return null;
  const company = ((await db.setting.findUnique({ where: { key: "company.profile" } }))?.value ??
    {}) as Company;
  const pdf = await renderToBuffer(<QuoteDocument q={q} company={company} />);
  return { pdf, filename: `brightnest-${q.number}${q.version > 1 ? `-v${q.version}` : ""}.pdf` };
}

export const pdfResponse = ({ pdf, filename }: { pdf: Buffer; filename: string }) =>
  new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
