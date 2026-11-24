/**
 * Parse an admin search string into the pieces each SQL query needs. Pure + tested.
 * "priya sha"   → tsquery "priya:* & sha:*" (prefix full-text), trigram text "priya sha"
 * "416-555-01"  → digits "41655501" (phone match on digits only)
 * "J-1046"      → jobNumber 1046;  "INV-2026-00036" → invoice fragment
 */
export type ParsedSearch = {
  text: string;
  /** Postgres to_tsquery('simple', …) with prefix matching; "" when there are no word tokens. */
  tsquery: string;
  /** Phone digits when the query has ≥ 4 digits and is mostly digits. */
  digits: string;
  jobNumber: number | null;
  /** Upper-cased invoice number fragment, e.g. "INV-2026-00036" or "00036". */
  invoice: string | null;
  email: string | null;
};

export const MIN_QUERY = 2;

export function parseSearch(raw: string): ParsedSearch | null {
  const text = raw.normalize("NFKC").trim().replace(/\s+/g, " ").slice(0, 100);
  if (text.length < MIN_QUERY) return null;
  const lower = text.toLowerCase();

  const tokens = lower
    .split(/[^\p{L}\p{N}]+/u)
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((t) => t.length > 0)
    .slice(0, 6);
  const tsquery = tokens.map((t) => `${t}:*`).join(" & ");

  const digitsOnly = text.replace(/\D/g, "");
  const nonDigits = text.replace(/[\d\s()+.-]/g, "");
  const digits = digitsOnly.length >= 4 && nonDigits.length === 0 ? digitsOnly : "";

  const job = /^(?:j|job)?[-\s#]*(\d{1,7})$/i.exec(text);
  const jobNumber = job && (/^j/i.test(text) || /^\d{1,6}$/.test(text)) ? Number(job[1]) : null;

  const inv = /^(?:inv[-\s]?)?(\d{4}-)?(\d{1,6})$/i.exec(text);
  const invoice = /^inv/i.test(text)
    ? text.toUpperCase().replace(/\s/g, "-")
    : inv && inv[1]
      ? `${inv[1]}${inv[2]!.padStart(5, "0")}`
      : null;

  const email = /^[^\s@]+@[^\s@]*$/.test(lower) ? lower : null;
  return { text, tsquery, digits, jobNumber, invoice, email };
}
