/**
 * Report → PDF (react-pdf, landscape Letter): title, range, KPIs, a simple chart drawn with SVG
 * (bars/columns/lines in the validated chart palette, legend when ≥ 2 series), then the table.
 * Used by the export route and scheduled report emails.
 */
import "server-only";

import {
  Document,
  G,
  Line,
  Page,
  Polyline,
  Rect,
  StyleSheet,
  Svg,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";

import { BRAND } from "@/lib/brand";
import { CHART_COLORS } from "@/lib/reports/export";
import { formatTick, formatValue } from "@/lib/reports/format";
import type { ChartSpec, Column, ReportResult, Row } from "@/lib/reports/types";

const s = StyleSheet.create({
  page: { padding: 32, fontFamily: "Helvetica", fontSize: 8.5, color: BRAND.ink },
  brand: { fontSize: 11, fontFamily: "Helvetica-Bold", color: BRAND.green },
  h1: { fontSize: 18, fontFamily: "Helvetica-Bold", marginTop: 4 },
  sub: { color: BRAND.muted, marginTop: 2, marginBottom: 12 },
  kpis: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  kpi: { borderWidth: 1, borderColor: BRAND.line, borderRadius: 6, padding: 8, width: 140 },
  kpiLabel: { fontSize: 7, color: BRAND.muted, textTransform: "uppercase" },
  kpiValue: { fontSize: 13, fontFamily: "Helvetica-Bold", marginTop: 3 },
  th: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: BRAND.ink,
    paddingBottom: 4,
    fontFamily: "Helvetica-Bold",
  },
  tr: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderColor: BRAND.line,
    paddingVertical: 3.5,
  },
  total: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderColor: BRAND.ink,
    paddingVertical: 4,
    fontFamily: "Helvetica-Bold",
  },
  h2: { fontSize: 11, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 6 },
  note: { color: BRAND.muted, marginTop: 8 },
  footer: {
    position: "absolute",
    bottom: 18,
    left: 32,
    right: 32,
    fontSize: 7,
    color: BRAND.muted,
    flexDirection: "row",
    justifyContent: "space-between",
  },
});

function Table({ columns, rows, totals }: { columns: Column[]; rows: Row[]; totals?: Row | null }) {
  const width = (c: Column, i: number) => (i === 0 ? { flex: 2.2 } : { flex: 1 });
  const cell = (c: Column, i: number, v: Row[string]) => (
    <Text
      key={c.key}
      style={{ ...width(c, i), textAlign: c.align === "right" ? "right" : "left", paddingRight: 4 }}
    >
      {formatValue(v, c.format)}
    </Text>
  );
  return (
    <View>
      <View style={s.th} fixed>
        {columns.map((c, i) => (
          <Text
            key={c.key}
            style={{
              ...width(c, i),
              textAlign: c.align === "right" ? "right" : "left",
              paddingRight: 4,
            }}
          >
            {c.label}
          </Text>
        ))}
      </View>
      {rows.map((r, j) => (
        <View key={j} style={s.tr} wrap={false}>
          {columns.map((c, i) => cell(c, i, r[c.key] ?? null))}
        </View>
      ))}
      {totals && (
        <View style={s.total} wrap={false}>
          {columns.map((c, i) => cell(c, i, totals[c.key] ?? null))}
        </View>
      )}
    </View>
  );
}

/** Minimal chart: one baseline, hairline gridlines, 2 px lines, ≤ 24 px bars, legend for ≥ 2 series. */
function Chart({ chart }: { chart: ChartSpec }) {
  const W = 720,
    H = 170,
    L = 56,
    B = 22,
    T = 8;
  const data = chart.data.slice(0, 40);
  const series = chart.series.slice(0, 5);
  const totals = data.map((d) =>
    chart.kind === "stacked"
      ? series.reduce((t, x) => t + Math.max(0, Number(d[x.key] ?? 0)), 0)
      : Math.max(0, ...series.map((x) => Number(d[x.key] ?? 0))),
  );
  const max = Math.max(1, ...totals);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const band = (W - L) / Math.max(1, data.length);
  const ticks = [0, 0.5, 1].map((f) => f * max);
  if (chart.kind === "hbar") {
    const rowH = Math.min(18, 160 / Math.max(1, data.length));
    const k = series[0]!;
    const hmax = Math.max(1, ...data.map((d) => Number(d[k.key] ?? 0)));
    return (
      <View style={{ marginBottom: 6 }}>
        {data.slice(0, 12).map((d, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", height: rowH }}>
            <Text style={{ width: 140, fontSize: 7.5 }}>{String(d[chart.x] ?? "")}</Text>
            <Svg width={460} height={rowH}>
              <Rect
                x={0}
                y={3}
                width={Math.max(1, (460 * Math.max(0, Number(d[k.key] ?? 0))) / hmax)}
                height={rowH - 6}
                fill={CHART_COLORS[0]}
              />
            </Svg>
            <Text style={{ marginLeft: 6, fontSize: 7.5 }}>
              {formatValue(Number(d[k.key] ?? 0), k.format)}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  const barW = Math.min(24, (band - 4) / (chart.kind === "bar" ? series.length : 1));
  return (
    <View style={{ marginBottom: 6 }}>
      <Svg width={W} height={H}>
        {ticks.map((t, i) => (
          <G key={i}>
            <Line x1={L} x2={W} y1={y(t)} y2={y(t)} stroke={BRAND.line} strokeWidth={0.75} />
            <Text
              x={L - 4}
              y={y(t) + 3}
              style={{ fontSize: 7 }}
              textAnchor="end"
              fill={BRAND.muted}
            >
              {formatTick(t, chart.yFormat)}
            </Text>
          </G>
        ))}
        {chart.kind === "line"
          ? series.map((x, si) => (
              <Polyline
                key={x.key}
                points={data
                  .map((d, i) => `${L + band * i + band / 2},${y(Number(d[x.key] ?? 0))}`)
                  .join(" ")}
                stroke={CHART_COLORS[si]}
                strokeWidth={2}
                fill="none"
              />
            ))
          : data.map((d, i) => {
              let acc = 0;
              return (
                <G key={i}>
                  {series.map((x, si) => {
                    const v = Math.max(0, Number(d[x.key] ?? 0));
                    const xPos =
                      chart.kind === "stacked"
                        ? L + band * i + (band - barW) / 2
                        : L + band * i + (band - barW * series.length) / 2 + si * barW;
                    const top = chart.kind === "stacked" ? y(acc + v) : y(v);
                    const h = chart.kind === "stacked" ? y(acc) - y(acc + v) : H - B - y(v);
                    acc += v;
                    return h > 0 ? (
                      <Rect
                        key={x.key}
                        x={xPos}
                        y={top}
                        width={Math.max(
                          1,
                          barW - (chart.kind === "bar" && series.length > 1 ? 1 : 0),
                        )}
                        height={Math.max(0, h - (chart.kind === "stacked" ? 1 : 0))}
                        fill={CHART_COLORS[si]}
                      />
                    ) : null;
                  })}
                </G>
              );
            })}
        {data.map((d, i) =>
          data.length <= 14 || i % Math.ceil(data.length / 14) === 0 ? (
            <Text
              key={i}
              x={L + band * i + band / 2}
              y={H - 8}
              style={{ fontSize: 6.5 }}
              textAnchor="middle"
              fill={BRAND.muted}
            >
              {String(d[chart.x] ?? "").slice(0, 14)}
            </Text>
          ) : null,
        )}
      </Svg>
      {series.length > 1 && (
        <View style={{ flexDirection: "row", gap: 12, marginLeft: L }}>
          {series.map((x, si) => (
            <View key={x.key} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <View
                style={{ width: 8, height: 8, backgroundColor: CHART_COLORS[si], borderRadius: 2 }}
              />
              <Text>{x.label}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function ReportDocument({
  r,
  company,
  generatedAt,
}: {
  r: ReportResult;
  company: string;
  generatedAt: string;
}) {
  return (
    <Document title={`${r.title} — ${r.subtitle}`} author={company}>
      <Page size="LETTER" orientation="landscape" style={s.page}>
        <Text style={s.brand}>{company}</Text>
        <Text style={s.h1}>{r.title}</Text>
        <Text style={s.sub}>{r.subtitle}</Text>
        <View style={s.kpis}>
          {r.kpis.map((k) => (
            <View key={k.label} style={s.kpi}>
              <Text style={s.kpiLabel}>{k.label}</Text>
              <Text style={s.kpiValue}>{formatValue(k.value, k.format)}</Text>
              {k.hint ? (
                <Text style={{ color: BRAND.muted, fontSize: 7, marginTop: 2 }}>{k.hint}</Text>
              ) : null}
            </View>
          ))}
        </View>
        {r.chart && r.chart.data.length > 0 && <Chart chart={r.chart} />}
        <Table columns={r.table.columns} rows={r.table.rows} totals={r.table.totals} />
        {r.extra && (
          <View wrap={false}>
            <Text style={s.h2}>{r.extra.title}</Text>
            <Table columns={r.extra.columns} rows={r.extra.rows} />
          </View>
        )}
        {r.notes?.map((n) => (
          <Text key={n} style={s.note}>
            {n}
          </Text>
        ))}
        <View style={s.footer} fixed>
          <Text>{`${company} · generated ${generatedAt}`}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export async function renderReportPdf(
  r: ReportResult,
  opts: { company?: string; now?: Date } = {},
): Promise<Buffer> {
  const generatedAt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(opts.now ?? new Date());
  return renderToBuffer(
    <ReportDocument
      r={r}
      company={opts.company ?? "Veraset Cleaning Services"}
      generatedAt={generatedAt}
    />,
  );
}
