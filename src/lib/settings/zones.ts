/**
 * Service-zone helpers (pure): FSA prefix lists and GeoJSON polygons drawn on the map.
 * Booking matches zones by FSA (src/lib/postal.ts findZone). The polygon is the drawn service area
 * (map display; pointInPolygon is ready for address checks once properties are geocoded).
 */
import { z } from "zod";

/** "M4M, m4l  L5" → ["M4M","M4L","L5"]: 2–3 character FSA prefixes, de-duplicated, sorted. */
export function parsePrefixes(raw: string): { prefixes: string[]; invalid: string[] } {
  const tokens = raw
    .toUpperCase()
    .split(/[\s,;]+/)
    .filter(Boolean);
  const ok = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]?$/;
  const prefixes = [...new Set(tokens.filter((t) => ok.test(t)))].sort();
  return { prefixes, invalid: tokens.filter((t) => !ok.test(t)) };
}

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const ring = z.array(position).min(4, "A polygon needs at least 3 corners");
export const polygonSchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z.array(ring).min(1).max(1),
});
export type ZonePolygon = z.infer<typeof polygonSchema>;

/** Close the ring (first point repeated last) and round to ~1 m (6 decimals). Null when not a polygon. */
export function normalisePolygon(input: unknown): ZonePolygon | null {
  const raw = typeof input === "string" ? safeJson(input) : input;
  const geo =
    raw && typeof raw === "object" && (raw as { type?: string }).type === "Feature"
      ? (raw as { geometry: unknown }).geometry
      : raw;
  if (
    !geo ||
    typeof geo !== "object" ||
    !Array.isArray((geo as { coordinates?: unknown }).coordinates)
  )
    return null;
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  const outer = ((geo as { coordinates: unknown[] }).coordinates[0] ?? []) as unknown[];
  if (!Array.isArray(outer)) return null;
  const pts = outer
    .filter(
      (p): p is [number, number] =>
        Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number",
    )
    .map(([x, y]) => [round(x), round(y)] as [number, number]);
  if (pts.length && (pts[0]![0] !== pts.at(-1)![0] || pts[0]![1] !== pts.at(-1)![1]))
    pts.push([...pts[0]!] as [number, number]);
  const parsed = polygonSchema.safeParse({ type: "Polygon", coordinates: [pts] });
  return parsed.success ? parsed.data : null;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** Ray casting on [lng, lat] (fine at city scale). */
export function pointInPolygon(lng: number, lat: number, polygon: ZonePolygon): boolean {
  const pts = polygon.coordinates[0]!;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Bounding box [minLng, minLat, maxLng, maxLat] for the SVG preview / map fit. */
export function bbox(polygon: ZonePolygon): [number, number, number, number] {
  const pts = polygon.coordinates[0]!;
  return [
    Math.min(...pts.map((p) => p[0])),
    Math.min(...pts.map((p) => p[1])),
    Math.max(...pts.map((p) => p[0])),
    Math.max(...pts.map((p) => p[1])),
  ];
}

/** A waitlisted postal code counts toward a zone when one of the zone's prefixes covers its FSA. */
export function prefixCovers(prefixes: string[], postal: string | null | undefined): boolean {
  const fsa = (postal ?? "").toUpperCase().replace(/\s+/g, "").slice(0, 3);
  return fsa.length === 3 && prefixes.some((p) => fsa.startsWith(p.toUpperCase()));
}
