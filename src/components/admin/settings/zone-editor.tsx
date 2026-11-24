"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  inputClass,
  labelClass,
  primaryBtn,
  secondaryBtn,
  textareaClass,
} from "@/components/admin/marketing/ui";
import { bbox, normalisePolygon, type ZonePolygon } from "@/lib/settings/zones";
import { saveZoneAction } from "@/server/actions/settings";

type G = {
  maps: {
    importLibrary(n: string): Promise<Record<string, unknown>>;
    event: { addListener(o: unknown, e: string, f: (...a: unknown[]) => void): void };
  };
};
type MapsWindow = Window & { google?: G; __bnZoneMapReady?: () => void };
type Pt = [number, number]; // [lng, lat]
const TORONTO = { lat: 43.7, lng: -79.4 };

let loader: Promise<G> | null = null;
function loadMaps(key: string) {
  const w = window as MapsWindow;
  loader ??= new Promise<G>((resolve, reject) => {
    if (w.google?.maps?.importLibrary) return resolve(w.google);
    w.__bnZoneMapReady = () => resolve(w.google!);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&v=weekly&callback=__bnZoneMapReady`;
    s.async = true;
    s.onerror = () => reject(new Error("Google Maps failed to load"));
    document.head.append(s);
  });
  return loader;
}

const ringOf = (p: ZonePolygon | null): Pt[] =>
  p ? p.coordinates[0]!.slice(0, -1).map(([x, y]) => [x, y] as Pt) : [];
const toGeo = (pts: Pt[]) =>
  pts.length >= 3 ? JSON.stringify({ type: "Polygon", coordinates: [[...pts, pts[0]!]] }) : "";

/** Click the map to add corners; drag corners to adjust. Coordinates are also editable as GeoJSON. */
function PolygonMap({
  points,
  onChange,
  color,
}: {
  points: Pt[];
  onChange: (p: Pt[]) => void;
  color: string;
}) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  const ref = React.useRef<HTMLDivElement>(null);
  const poly = React.useRef<{
    setPath(p: unknown): void;
    getPath(): { getArray(): { lat(): number; lng(): number }[] };
    setOptions(o: unknown): void;
  } | null>(null);
  const latest = React.useRef(points);
  latest.current = points;
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!key || !ref.current) return;
    let cancelled = false;
    loadMaps(key)
      .then(async (g) => {
        if (cancelled || !ref.current) return;
        const { Map, Polygon, LatLngBounds } = (await g.maps.importLibrary(
          "maps",
        )) as unknown as Record<
          string,
          new (...a: unknown[]) => Record<string, (...a: unknown[]) => unknown>
        >;
        const pts = latest.current;
        const map = new Map!(ref.current, {
          center: pts[0] ? { lat: pts[0][1], lng: pts[0][0] } : TORONTO,
          zoom: 11,
          mapTypeControl: false,
          streetViewControl: false,
          clickableIcons: false,
        });
        const p = new Polygon!({
          map,
          paths: pts.map(([lng, lat]) => ({ lat, lng })),
          editable: true,
          strokeColor: color,
          fillColor: color,
          fillOpacity: 0.2,
          strokeWeight: 2,
        }) as unknown as NonNullable<typeof poly.current>;
        poly.current = p;
        if (pts.length) {
          const b = new LatLngBounds!();
          for (const [lng, lat] of pts) b.extend!({ lat, lng });
          map.fitBounds!(b);
        }
        const sync = () =>
          onChange(
            p
              .getPath()
              .getArray()
              .map(
                (ll) => [Math.round(ll.lng() * 1e6) / 1e6, Math.round(ll.lat() * 1e6) / 1e6] as Pt,
              ),
          );
        g.maps.event.addListener(map, "click", (e) => {
          const ll = (e as { latLng: { lat(): number; lng(): number } }).latLng;
          onChange([
            ...latest.current,
            [Math.round(ll.lng() * 1e6) / 1e6, Math.round(ll.lat() * 1e6) / 1e6],
          ]);
        });
        const path = p.getPath() as unknown;
        for (const ev of ["set_at", "insert_at", "remove_at"])
          g.maps.event.addListener(path, ev, sync);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
    };
    // The map is created once; later point changes are pushed by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  React.useEffect(() => {
    const p = poly.current;
    if (!p) return;
    const cur = p
      .getPath()
      .getArray()
      .map((ll) => [ll.lng(), ll.lat()]);
    if (
      JSON.stringify(cur.map((c) => c.map((n) => Math.round(n * 1e6) / 1e6))) !==
      JSON.stringify(points)
    )
      p.setPath(points.map(([lng, lat]) => ({ lat, lng })));
    p.setOptions({ strokeColor: color, fillColor: color });
  }, [points, color]);

  if (!key || failed)
    return (
      <div className="flex flex-col gap-2">
        <Preview points={points} color={color} />
        <p className="text-sm text-ink-2">
          {failed
            ? "Google Maps didn't load."
            : "Add NEXT_PUBLIC_GOOGLE_MAPS_API_KEY to draw on a map."}{" "}
          You can paste or edit the area&apos;s coordinates below (GeoJSON, e.g. exported from
          geojson.io).
        </p>
      </div>
    );
  return (
    <div
      ref={ref}
      className="h-[420px] w-full rounded-card-admin border border-line"
      role="application"
      aria-label="Zone map: click to add corners, drag corners to move them"
    />
  );
}

/** Schematic SVG of the polygon (no tiles) when no Maps key is configured. */
function Preview({ points, color }: { points: Pt[]; color: string }) {
  const geo =
    points.length >= 3
      ? normalisePolygon({ type: "Polygon", coordinates: [[...points, points[0]!]] })
      : null;
  if (!geo)
    return (
      <div className="grid h-48 place-items-center rounded-card-admin border border-dashed border-line-strong text-ink-2">
        No area drawn
      </div>
    );
  const [x0, y0, x1, y1] = bbox(geo);
  const w = Math.max(x1 - x0, 1e-6);
  const h = Math.max(y1 - y0, 1e-6);
  const pts = points
    .map(
      ([x, y]) =>
        `${(((x - x0) / w) * 280 + 10).toFixed(1)},${(((y1 - y) / h) * 180 + 10).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg
      viewBox="0 0 300 200"
      className="h-48 w-full rounded-card-admin border border-line bg-admin-ground"
      role="img"
      aria-label={`Zone outline with ${points.length} corners`}
    >
      <polygon points={pts} fill={color} fillOpacity={0.2} stroke={color} strokeWidth={2} />
    </svg>
  );
}

export type ZoneInput = {
  id: string | null;
  name: string;
  code: string;
  cityId: string;
  prefixes: string[];
  polygon: unknown;
  capacityPerSlot: number;
  surchargeCents: number;
  color: string | null;
};

export function ZoneEditor({
  zone,
  cities,
  canEdit,
}: {
  zone: ZoneInput;
  cities: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [f, setF] = React.useState({
    name: zone.name,
    code: zone.code,
    cityId: zone.cityId || cities[0]?.id || "",
    prefixes: zone.prefixes.join(", "),
    capacityPerSlot: zone.capacityPerSlot,
    surcharge: (zone.surchargeCents / 100).toFixed(2),
    color: zone.color ?? "#0E7C66",
  });
  const [points, setPoints] = React.useState<Pt[]>(() => ringOf(normalisePolygon(zone.polygon)));
  const [geoText, setGeoText] = React.useState(() => toGeo(ringOf(normalisePolygon(zone.polygon))));
  const set = (patch: Partial<typeof f>) => setF((s) => ({ ...s, ...patch }));
  const update = (p: Pt[]) => {
    setPoints(p);
    setGeoText(toGeo(p));
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveZoneAction(zone.id, {
        name: f.name,
        code: f.code,
        cityId: f.cityId,
        prefixes: f.prefixes,
        polygon: geoText,
        capacityPerSlot: f.capacityPerSlot,
        surchargeCents: Math.round(Number(f.surcharge || 0) * 100),
        color: f.color,
      });
      if (!r.ok) return void toast.error(r.error);
      toast.success("Zone saved");
      if (!zone.id && r.id) router.push(`/admin/settings/zones/${r.id}`);
      else router.refresh();
    });
  };
  return (
    <form onSubmit={submit} aria-label="Zone" className="flex flex-col gap-5">
      <fieldset
        disabled={!canEdit || pending}
        className="grid gap-3 rounded-card-admin border border-line bg-surface p-5 sm:grid-cols-3"
      >
        <label className={labelClass}>
          Name
          <input
            className={inputClass}
            required
            minLength={2}
            value={f.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label className={labelClass}>
          Code
          <input
            className={inputClass}
            required
            pattern="[A-Za-z0-9-]{2,12}"
            value={f.code}
            onChange={(e) => set({ code: e.target.value.toUpperCase() })}
          />
        </label>
        <label className={labelClass}>
          City
          <select
            className={inputClass}
            value={f.cityId}
            onChange={(e) => set({ cityId: e.target.value })}
          >
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={`${labelClass} sm:col-span-3`}>
          Postal-code prefixes
          <input
            className={inputClass}
            value={f.prefixes}
            onChange={(e) => set({ prefixes: e.target.value })}
            placeholder="M4M, M4L, L5"
            aria-describedby="zone-prefix-hint"
          />
          <span id="zone-prefix-hint" className="text-xs font-normal text-ink-muted">
            First 2–3 characters of the postal code. Online booking matches by these;
            &ldquo;L5&rdquo; covers every L5x.
          </span>
        </label>
        <label className={labelClass}>
          Cleaners per arrival window
          <input
            type="number"
            min={1}
            max={50}
            className={inputClass}
            value={f.capacityPerSlot}
            onChange={(e) => set({ capacityPerSlot: Number(e.target.value) })}
          />
        </label>
        <label className={labelClass}>
          Zone surcharge ($)
          <input
            inputMode="decimal"
            className={inputClass}
            value={f.surcharge}
            onChange={(e) => set({ surcharge: e.target.value })}
            pattern="\d+(\.\d{1,2})?"
          />
        </label>
        <label className={labelClass}>
          Map colour
          <input
            type="color"
            className="h-11 w-20 rounded-input border border-line-strong"
            value={f.color}
            onChange={(e) => set({ color: e.target.value })}
          />
        </label>
      </fieldset>
      <section
        aria-labelledby="zone-area-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="zone-area-h" className="font-display text-lg font-bold text-ink">
            Area on the map{" "}
            <span className="font-sans text-sm font-normal text-ink-2">
              ({points.length} corners)
            </span>
          </h2>
          {canEdit && (
            <span className="flex gap-2">
              <button
                type="button"
                className={secondaryBtn}
                disabled={!points.length}
                onClick={() => update(points.slice(0, -1))}
              >
                Undo last corner
              </button>
              <button
                type="button"
                className={secondaryBtn}
                disabled={!points.length}
                onClick={() => update([])}
              >
                Clear area
              </button>
            </span>
          )}
        </div>
        <PolygonMap points={points} onChange={update} color={f.color} />
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-ink">
            Edit coordinates (GeoJSON)
          </summary>
          <label className={labelClass} htmlFor="zone-geojson">
            GeoJSON polygon
            <textarea
              id="zone-geojson"
              rows={5}
              className={`${textareaClass} font-mono text-xs`}
              value={geoText}
              disabled={!canEdit}
              onChange={(e) => {
                setGeoText(e.target.value);
                const g = normalisePolygon(e.target.value);
                if (g) setPoints(ringOf(g));
                else if (!e.target.value.trim()) setPoints([]);
              }}
            />
          </label>
        </details>
      </section>
      {canEdit && (
        <div>
          <button type="submit" className={primaryBtn} disabled={pending}>
            {pending ? "Saving…" : "Save zone"}
          </button>
        </div>
      )}
    </form>
  );
}
