import { ImageResponse } from "next/og";

import { BRAND } from "@/lib/brand";

/** Staff app icons (PNG): /icons/staff/{96|180|192|512}; "512-maskable" keeps the mark in the safe zone. */
const SIZES = new Set(["96", "180", "192", "512", "512-maskable"]);

export const dynamic = "force-static";
export function generateStaticParams() {
  return [...SIZES].map((size) => ({ size }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  if (!SIZES.has(size)) return new Response("Not found", { status: 404 });
  const maskable = size.endsWith("maskable");
  const px = Number.parseInt(size, 10);
  const mark = Math.round(px * (maskable ? 0.42 : 0.56));
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: BRAND.green,
        borderRadius: maskable || px === 180 ? 0 : Math.round(px * 0.22),
      }}
    >
      <svg width={mark} height={mark} viewBox="0 0 24 24" fill={BRAND.sun}>
        <path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z" />
        <circle cx="19" cy="19" r="2.2" />
      </svg>
    </div>,
    { width: px, height: px, headers: { "Cache-Control": "public, max-age=604800, immutable" } },
  );
}
