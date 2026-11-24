/** Canadian postal codes and service-zone matching (pure; used by forms and the booking flow). */

// Letters D, F, I, O, Q, U never appear; W and Z never start a code.
const POSTAL_RE = /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])\s?(\d[ABCEGHJ-NPRSTV-Z]\d)$/i;

/** "p3e2c5" → "P3E 2C5". Returns null when it isn't a valid Canadian postal code. */
export function normalizePostal(input: string): string | null {
  const m = input.trim().toUpperCase().replace(/\s+/g, " ").match(POSTAL_RE);
  return m ? `${m[1]} ${m[2]}` : null;
}

/** Forward sortation area, e.g. "M4M". Accepts a full code or a 3-character FSA. */
export function fsaOf(input: string): string | null {
  const full = normalizePostal(input);
  if (full) return full.slice(0, 3);
  const fsa = input.trim().toUpperCase();
  return /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]$/.test(fsa) ? fsa : null;
}

export type ZoneLike = { id: string; fsaPrefixes: string[]; active?: boolean };

/**
 * First active zone whose prefixes cover the code. Prefixes may be full FSAs ("M4M") or broader
 * ("L5" covers all of L5x). The most specific (longest) prefix wins when zones overlap.
 */
export function findZone<Z extends ZoneLike>(postalOrFsa: string, zones: Z[]): Z | null {
  const fsa = fsaOf(postalOrFsa);
  if (!fsa) return null;
  let best: { zone: Z; len: number } | null = null;
  for (const zone of zones) {
    if (zone.active === false) continue;
    for (const prefix of zone.fsaPrefixes) {
      const p = prefix.toUpperCase();
      if (fsa.startsWith(p) && (!best || p.length > best.len)) best = { zone, len: p.length };
    }
  }
  return best?.zone ?? null;
}
