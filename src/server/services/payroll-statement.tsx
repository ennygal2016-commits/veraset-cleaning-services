/**
 * Pay-period PDF (react-pdf): contractor statement, or for employees an earnings summary (gross;
 * statutory deductions appear on the payroll provider's stub). Jobs/hours, earning lines, total.
 */
import "server-only";

import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

import { BRAND } from "@/lib/brand";
import { formatCents } from "@/lib/money";
import { db } from "@/server/db";

import type { Timesheet } from "./payroll";

const s = StyleSheet.create({
  page: { padding: 44, fontFamily: "Helvetica", fontSize: 10, color: BRAND.ink },
  brand: { fontSize: 18, fontFamily: "Helvetica-Bold", color: BRAND.green },
  h1: { fontSize: 16, fontFamily: "Helvetica-Bold", marginTop: 14 },
  muted: { color: BRAND.muted },
  th: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: BRAND.line,
    paddingBottom: 5,
    marginTop: 18,
    fontFamily: "Helvetica-Bold",
  },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: BRAND.line, paddingVertical: 5 },
  c1: { flex: 1 },
  c2: { width: 90, textAlign: "right" },
  total: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 12,
    paddingTop: 6,
    borderTopWidth: 1,
    borderColor: BRAND.ink,
    fontFamily: "Helvetica-Bold",
    fontSize: 12,
  },
  footer: {
    position: "absolute",
    bottom: 30,
    left: 44,
    right: 44,
    fontSize: 8,
    color: BRAND.muted,
    textAlign: "center",
  },
});

type Row = Timesheet["rows"][number];
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
  }).format(d);

function Statement({
  row,
  sheet,
  company,
}: {
  row: Row;
  sheet: Timesheet;
  company: { name?: string; hstNumber?: string };
}) {
  const p = row.pay!;
  const contractor = row.staff.employmentType === "CONTRACTOR";
  const title = contractor ? "Contractor statement" : "Earnings summary";
  return (
    <Document title={`${title} — ${row.name}`} author={company.name ?? "Veraset"}>
      <Page size="LETTER" style={s.page}>
        <Text style={s.brand}>{company.name ?? "Veraset Cleaning Services"}</Text>
        <Text style={s.h1}>{title}</Text>
        <Text>
          {row.name}
          {row.staff.employeeNumber ? ` · #${row.staff.employeeNumber}` : ""}
        </Text>
        <Text
          style={s.muted}
        >{`Period ${sheet.period.startDate.toISOString().slice(0, 10)} to ${sheet.period.endDate.toISOString().slice(0, 10)} · ${row.rule?.name ?? ""}`}</Text>
        <View style={s.th}>
          <Text style={s.c1}>Visit</Text>
          <Text style={s.c2}>Hours</Text>
        </View>
        {row.entries
          .filter((e) => e.status === "APPROVED")
          .map((e) => (
            <View key={e.id} style={s.tr} wrap={false}>
              <Text
                style={s.c1}
              >{`${day(e.clockInAt)} · ${e.job ? `J-${e.job.number} ${e.job.client.displayName}` : "Time"}`}</Text>
              <Text style={s.c2}>{((e.minutes ?? 0) / 60).toFixed(2)}</Text>
            </View>
          ))}
        <View style={s.th}>
          <Text style={s.c1}>Earnings</Text>
          <Text style={s.c2}>Amount</Text>
        </View>
        {p.lines.map((l, i) => (
          <View key={i} style={s.tr}>
            <Text style={s.c1}>{l.label}</Text>
            <Text style={s.c2}>{formatCents(l.amountCents)}</Text>
          </View>
        ))}
        <View style={s.total}>
          <Text>{contractor ? "Total payable" : "Gross earnings"}</Text>
          <Text>{formatCents(p.totalCents)}</Text>
        </View>
        <Text style={[s.muted, { marginTop: 16 }]}>
          {contractor
            ? "Contractors are responsible for their own income tax, CPP and (if registered) HST. Keep this statement for your records."
            : "Gross earnings before deductions. Income tax, CPP and EI are shown on your pay stub from our payroll provider."}
        </Text>
        <Text
          style={s.footer}
          fixed
        >{`${company.name ?? "Veraset Cleaning Services"}${company.hstNumber ? ` · HST ${company.hstNumber}` : ""}`}</Text>
      </Page>
    </Document>
  );
}

export async function renderContractorStatement(
  sheet: Timesheet,
  staffId: string,
  opts: { anyEmployment?: boolean } = {},
) {
  const row = sheet.rows.find(
    (r) =>
      r.staff.id === staffId &&
      (opts.anyEmployment || r.staff.employmentType === "CONTRACTOR") &&
      r.pay,
  );
  if (!row) return null;
  const company = ((await db.setting.findUnique({ where: { key: "company.profile" } }))?.value ??
    {}) as { name?: string; hstNumber?: string };
  return {
    pdf: await renderToBuffer(<Statement row={row} sheet={sheet} company={company} />),
    filename: `statement-${row.name.replace(/\W+/g, "-").toLowerCase()}-${sheet.period.startDate.toISOString().slice(0, 10)}.pdf`,
  };
}
