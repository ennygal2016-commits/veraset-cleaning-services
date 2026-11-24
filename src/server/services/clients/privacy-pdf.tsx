/** PDF version of a client's data export: one section per category, records as label/value rows. */
import "server-only";

import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

import { BRAND } from "@/lib/brand";

import type { ClientDataExport } from "./privacy-export";

const s = StyleSheet.create({
  page: { padding: 40, fontFamily: "Helvetica", fontSize: 9, color: BRAND.ink },
  brand: { fontSize: 18, fontFamily: "Helvetica-Bold", color: BRAND.green },
  h1: { fontSize: 16, fontFamily: "Helvetica-Bold", marginTop: 10 },
  muted: { color: BRAND.muted },
  h2: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    marginTop: 16,
    marginBottom: 4,
    paddingBottom: 3,
    borderBottomWidth: 1,
    borderColor: BRAND.line,
  },
  rec: { paddingVertical: 4, borderBottomWidth: 0.5, borderColor: BRAND.line },
  row: { flexDirection: "row" },
  k: { width: 130, color: BRAND.muted },
  v: { flex: 1 },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 40,
    right: 40,
    fontSize: 7,
    color: BRAND.muted,
    textAlign: "center",
  },
});

const TITLES: Record<string, string> = {
  client: "Client",
  contacts: "Contacts",
  properties: "Properties",
  recurringPlans: "Recurring plans",
  visits: "Visits",
  invoices: "Invoices",
  payments: "Payments",
  quotes: "Quotes",
  supportTickets: "Support tickets",
  cleanerPreferences: "Cleaner preferences",
  officeNotes: "Office notes",
  files: "Files",
  leads: "Enquiries",
  messagesSent: "Messages sent",
  consents: "Consent records",
  referrals: "Referrals",
  reviews: "Reviews",
  privacyRequests: "Privacy requests",
};
const label = (k: string) =>
  k
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/ Cents$/, " ($)");

function fmt(k: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (v instanceof Date) return v.toISOString().replace("T", " ").slice(0, 16);
  if (typeof v === "number" && /Cents$/.test(k)) return (v / 100).toFixed(2);
  if (Array.isArray(v))
    return v.length
      ? v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ")
      : "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function Record_({ obj }: { obj: Record<string, unknown> }) {
  return (
    <View style={s.rec} wrap={false}>
      {Object.entries(obj).map(([k, v]) => (
        <View key={k} style={s.row}>
          <Text style={s.k}>{label(k)}</Text>
          <Text style={s.v}>{fmt(k, v)}</Text>
        </View>
      ))}
    </View>
  );
}

function ExportDocument({ data }: { data: ClientDataExport }) {
  const sections = Object.entries(data).filter(([k]) => TITLES[k]);
  return (
    <Document title={`Data export — client #${data.client.number}`} author="Veraset">
      <Page size="LETTER" style={s.page}>
        <Text style={s.brand}>Veraset Cleaning Services</Text>
        <Text style={s.h1}>Personal information export</Text>
        <Text
          style={s.muted}
        >{`${data.client.name} · client #${data.client.number} · generated ${data.generatedAt.slice(0, 16).replace("T", " ")} UTC`}</Text>
        <Text style={[s.muted, { marginTop: 4 }]}>{data.notice}</Text>
        {sections.map(([k, v]) => {
          const list = Array.isArray(v)
            ? (v as Record<string, unknown>[])
            : k === "referrals"
              ? [
                  ...(v as { made: Record<string, unknown>[] }).made.map((r) => ({
                    direction: "made",
                    ...r,
                  })),
                  ...(v as { received: Record<string, unknown>[] }).received.map((r) => ({
                    direction: "received",
                    ...r,
                  })),
                ]
              : [v as Record<string, unknown>];
          return (
            <View key={k}>
              <Text style={s.h2}>{`${TITLES[k]} (${list.length})`}</Text>
              {list.length ? (
                list.map((r, i) => <Record_ key={i} obj={r} />)
              ) : (
                <Text style={s.muted}>None</Text>
              )}
            </View>
          );
        })}
        <Text
          style={s.footer}
          fixed
          render={({ pageNumber, totalPages }) =>
            `Confidential — personal information · page ${pageNumber} of ${totalPages}`
          }
        />
      </Page>
    </Document>
  );
}

export async function renderClientExportPdf(data: ClientDataExport): Promise<Buffer> {
  return renderToBuffer(<ExportDocument data={data} />);
}
