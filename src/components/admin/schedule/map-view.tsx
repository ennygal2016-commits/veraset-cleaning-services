"use client";

import * as React from "react";
import Link from "next/link";

import type { getMapData } from "@/server/services/schedule-board";

import { timeRange } from "./board-utils";

type MapData = Awaited<ReturnType<typeof getMapData>>;
type G = { maps: { importLibrary(n: string): Promise<Record<string, unknown>> } };
type MapsWindow = Window & { google?: G; __bnMapReady?: () => void };

// Token colours by status (pins) and a fixed palette for routes (distinct, legible on the map).
const PIN: Record<string, string> = {
  REQUESTED: "#1D4ED8",
  CONFIRMED: "#1D4ED8",
  SCHEDULED: "#1D4ED8",
  EN_ROUTE: "#FFC94A",
  IN_PROGRESS: "#0E7C66",
  COMPLETED: "#5B6E7A",
  INVOICED: "#5B6E7A",
  PAID: "#5B6E7A",
};
const ROUTE = [
  "#0E7C66",
  "#1D4ED8",
  "#C2410C",
  "#7C3AED",
  "#0A5F4E",
  "#B45309",
  "#0369A1",
  "#BE185D",
];

let loader: Promise<G> | null = null;
function loadMaps(key: string) {
  const w = window as MapsWindow;
  loader ??= new Promise<G>((resolve, reject) => {
    if (w.google?.maps?.importLibrary) return resolve(w.google);
    w.__bnMapReady = () => resolve(w.google!);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&v=weekly&callback=__bnMapReady`;
    s.async = true;
    s.onerror = () => reject(new Error("Google Maps failed to load"));
    document.head.append(s);
  });
  return loader;
}

/** Google Map (pins by status, routes in suggested order) or, without an API key, a schematic plot. */
export function MapView({ data }: { data: MapData }) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  const ref = React.useRef<HTMLDivElement>(null);
  const [failed, setFailed] = React.useState(false);
  const located = data.pins.filter((p) => p.lat != null && p.lng != null);

  React.useEffect(() => {
    if (!key || !ref.current || !located.length) return;
    let cancelled = false;
    loadMaps(key)
      .then(async (g) => {
        if (cancelled || !ref.current) return;
        const { Map, Marker, Polyline, LatLngBounds } = (await g.maps.importLibrary(
          "maps",
        )) as unknown as Record<
          string,
          new (...a: unknown[]) => { extend?(p: unknown): void; fitBounds?(b: unknown): void }
        >;
        const markerLib = (await g.maps.importLibrary("marker")) as unknown as {
          Marker?: typeof Marker;
        };
        const map = new Map!(ref.current, {
          center: { lat: located[0]!.lat, lng: located[0]!.lng },
          zoom: 11,
          mapTypeControl: false,
          streetViewControl: false,
        });
        const bounds = new LatLngBounds!();
        for (const p of located) {
          const pos = { lat: p.lat!, lng: p.lng! };
          bounds.extend?.(pos);
          new (markerLib.Marker ?? Marker)!({
            map,
            position: pos,
            title: `J-${p.number} ${p.client} ${timeRange(p.start, p.minutes)}`,
            label: { text: String(p.number).slice(-3), color: "#fff", fontSize: "10px" },
            icon: {
              path: 0,
              scale: 11,
              fillColor: PIN[p.status] ?? "#1D4ED8",
              fillOpacity: 1,
              strokeColor: "#fff",
              strokeWeight: 2,
            },
          });
        }
        data.routes.forEach((r, i) => {
          const path = r.stops
            .filter((s) => s.lat != null)
            .map((s) => ({ lat: s.lat!, lng: s.lng! }));
          if (path.length > 1)
            new Polyline!({
              map,
              path,
              strokeColor: ROUTE[i % ROUTE.length],
              strokeOpacity: 0.85,
              strokeWeight: 3,
            });
        });
        map.fitBounds?.(bounds);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [key, data, located]);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section
        aria-label="Map of today's jobs"
        className="overflow-hidden rounded-card-admin border border-line bg-surface"
      >
        {key && !failed ? (
          <div ref={ref} className="h-[560px] w-full" />
        ) : (
          <Schematic data={data} />
        )}
      </section>
      <section
        aria-labelledby="routes-h"
        className="flex flex-col gap-3 rounded-card-admin border border-line bg-surface p-4"
      >
        <h2 id="routes-h" className="font-display text-base font-bold text-ink">
          Routes
        </h2>
        {data.routes.map((r, i) => (
          <div key={r.staffId}>
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <span
                aria-hidden
                className="size-3 rounded-full"
                style={{ background: ROUTE[i % ROUTE.length] }}
              />
              {r.name}
            </p>
            <ol className="mt-1 ml-5 list-decimal text-sm text-ink-2">
              {r.stops.map((s) => (
                <li key={s.jobId}>
                  <Link className="underline" href={`/admin/jobs/${s.jobId}`}>
                    J-{s.number}
                  </Link>{" "}
                  · {timeRange(s.start, 0).split("–")[0]}
                </li>
              ))}
            </ol>
          </div>
        ))}
        {!data.routes.length && <p className="text-sm text-ink-muted">No assigned jobs.</p>}
        {data.pins.length > located.length && (
          <p className="text-xs text-ink-muted">
            {data.pins.length - located.length} job(s) have no map location yet.
          </p>
        )}
      </section>
    </div>
  );
}

/** No-key fallback: plot pins on an equirectangular box so routes still read correctly. */
function Schematic({ data }: { data: MapData }) {
  const pts = data.pins.filter((p) => p.lat != null && p.lng != null);
  if (!pts.length)
    return <p className="p-8 text-center text-ink-2">No jobs with a location on this day.</p>;
  const lats = pts.map((p) => p.lat!);
  const lngs = pts.map((p) => p.lng!);
  const [minLat, maxLat, minLng, maxLng] = [
    Math.min(...lats),
    Math.max(...lats),
    Math.min(...lngs),
    Math.max(...lngs),
  ];
  const W = 800;
  const H = 520;
  const pad = 40;
  const x = (lng: number) =>
    pad + ((lng - minLng) / Math.max(0.01, maxLng - minLng)) * (W - pad * 2);
  const y = (lat: number) =>
    H - pad - ((lat - minLat) / Math.max(0.01, maxLat - minLat)) * (H - pad * 2);
  return (
    <figure className="flex flex-col">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-[520px] w-full bg-admin-ground"
        role="img"
        aria-label={`${pts.length} jobs plotted; routes connect each cleaner's stops in order`}
      >
        {data.routes.map((r, i) => {
          const stops = r.stops.filter((s) => s.lat != null);
          return stops.length > 1 ? (
            <polyline
              key={r.staffId}
              points={stops.map((s) => `${x(s.lng!)},${y(s.lat!)}`).join(" ")}
              fill="none"
              stroke={ROUTE[i % ROUTE.length]}
              strokeWidth={3}
              strokeOpacity={0.8}
            />
          ) : null;
        })}
        {pts.map((p) => (
          <g key={p.id}>
            <circle
              cx={x(p.lng!)}
              cy={y(p.lat!)}
              r={11}
              fill={PIN[p.status] ?? "#1D4ED8"}
              stroke="#fff"
              strokeWidth={2}
            />
            <text
              x={x(p.lng!)}
              y={y(p.lat!) + 3.5}
              textAnchor="middle"
              fontSize={9}
              fill="#fff"
              fontWeight={700}
            >
              {String(p.number).slice(-3)}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="px-4 py-2 text-xs text-ink-muted">
        Schematic view — add NEXT_PUBLIC_GOOGLE_MAPS_API_KEY for the live map.
      </figcaption>
    </figure>
  );
}
