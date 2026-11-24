/**
 * RFC 4180 CSV (pure; safe in client components): quoted fields, "" escapes, CR/LF/CRLF line
 * ends, embedded newlines, a leading BOM, and `;` or tab delimiters (auto-detected from the header).
 */
export function detectDelimiter(text: string): "," | ";" | "\t" {
  const nl = text.search(/\r?\n/);
  const head = nl === -1 ? text : text.slice(0, nl);
  const count = (d: string) => head.split(d).length - 1;
  const [best] = ([",", ";", "\t"] as const)
    .map((d) => [d, count(d)] as const)
    .sort((a, b) => b[1] - a[1]);
  return best && best[1] > 0 ? best[0] : ",";
}

export function parseCsv(input: string, delimiter = detectDelimiter(input)): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  // Drop fully blank lines (common at the end of exported files).
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

/** One CSV cell, always quoted; formula-leading values are neutralised (CSV injection). */
export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
