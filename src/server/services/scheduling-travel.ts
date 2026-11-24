/**
 * Travel minutes between places for the conflict engine. Order of preference:
 *   1. TravelTimeCache (Google results kept 30 days; estimates kept 1 day)
 *   2. Google Distance Matrix (GOOGLE_MAPS_SERVER_KEY; ≤ 25×25 per request, 2.5 s timeout)
 *   3. Straight-line (haversine) when both places have coordinates, else the FSA heuristic
 * buildTravelLookup() preloads every pair once, then returns a synchronous lookup.
 */
import "server-only";

import { env } from "@/env";
import { db } from "@/server/db";

import { fsaMinutes, straightLineMinutes, type Place, type TravelLookup } from "./scheduling";

const GOOGLE_TTL = 30 * 86_400_000;
const ESTIMATE_TTL = 86_400_000;

export function placeOf(p: {
  latitude: number | null;
  longitude: number | null;
  fsa: string | null;
  id?: string;
}): Place {
  if (p.latitude != null && p.longitude != null)
    return {
      key: `${p.latitude.toFixed(3)},${p.longitude.toFixed(3)}`,
      lat: p.latitude,
      lng: p.longitude,
      fsa: p.fsa,
    };
  return { key: `fsa:${p.fsa ?? "?"}`, fsa: p.fsa };
}

export const estimate = (a: Place, b: Place) => straightLineMinutes(a, b) ?? fsaMinutes(a, b);

async function googleMatrix(origins: Place[], dests: Place[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const key = env.GOOGLE_MAPS_SERVER_KEY;
  const usable = (p: Place) => p.lat != null && p.lng != null;
  const o = origins.filter(usable).slice(0, 25);
  const d = dests.filter(usable).slice(0, 25);
  if (!key || !o.length || !d.length) return out;
  const url = new URL("https://maps.googleapis.com/maps/api/distancematrix/json");
  url.searchParams.set("origins", o.map((p) => `${p.lat},${p.lng}`).join("|"));
  url.searchParams.set("destinations", d.map((p) => `${p.lat},${p.lng}`).join("|"));
  url.searchParams.set("mode", "driving");
  url.searchParams.set("key", key);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2_500) });
    if (!res.ok) return out;
    const body = (await res.json()) as {
      rows?: { elements?: { status: string; duration?: { value: number } }[] }[];
    };
    body.rows?.forEach((row, i) =>
      row.elements?.forEach((el, k) => {
        if (el.status === "OK" && el.duration)
          out.set(`${o[i]!.key}|${d[k]!.key}`, Math.ceil(el.duration.value / 60));
      }),
    );
  } catch (err) {
    console.warn("[travel] distance matrix failed:", (err as Error).message);
  }
  return out;
}

export async function buildTravelLookup(places: Place[]): Promise<TravelLookup> {
  const uniq = [...new Map(places.map((p) => [p.key, p])).values()];
  const keys = uniq.map((p) => p.key);
  const memo = new Map<string, number>();
  if (uniq.length > 1) {
    const cached = await db.travelTimeCache.findMany({
      where: { originKey: { in: keys }, destKey: { in: keys } },
    });
    const now = Date.now();
    for (const c of cached) {
      const fresh =
        now - c.fetchedAt.getTime() < (c.source === "google" ? GOOGLE_TTL : ESTIMATE_TTL);
      if (fresh && (c.source === "google" || !env.GOOGLE_MAPS_SERVER_KEY))
        memo.set(`${c.originKey}|${c.destKey}`, c.minutes);
    }
    const missing = uniq.flatMap((a) =>
      uniq
        .filter((b) => b.key !== a.key && !memo.has(`${a.key}|${b.key}`))
        .map((b) => [a, b] as const),
    );
    if (missing.length) {
      const fromGoogle = await googleMatrix(
        [...new Map(missing.map(([a]) => [a.key, a])).values()],
        [...new Map(missing.map(([, b]) => [b.key, b])).values()],
      );
      const rows = missing.map(([a, b]) => {
        const g = fromGoogle.get(`${a.key}|${b.key}`);
        const minutes = g ?? estimate(a, b);
        memo.set(`${a.key}|${b.key}`, minutes);
        return {
          originKey: a.key,
          destKey: b.key,
          minutes,
          source: g != null ? "google" : a.lat != null && b.lat != null ? "haversine" : "fsa",
        };
      });
      // Best-effort cache write; a failed write never blocks scheduling.
      await db
        .$transaction(
          rows.map((r) =>
            db.travelTimeCache.upsert({
              where: { originKey_destKey: { originKey: r.originKey, destKey: r.destKey } },
              create: r,
              update: { minutes: r.minutes, source: r.source, fetchedAt: new Date() },
            }),
          ),
        )
        .catch(() => undefined);
    }
  }
  return (a, b) => (a.key === b.key ? 0 : (memo.get(`${a.key}|${b.key}`) ?? estimate(a, b)));
}
