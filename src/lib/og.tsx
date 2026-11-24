import { ImageResponse } from "next/og";

import { BRAND } from "./brand";

export const OG_SIZE = { width: 1200, height: 630 };

/** Shared 1200×630 social card: eyebrow, headline, brand mark. Uses the built-in font (no network). */
export function ogCard({ eyebrow, title }: { eyebrow: string; title: string }) {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        background: BRAND.ink,
        color: "white",
        padding: 72,
        position: "relative",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: -160,
          right: -120,
          width: 520,
          height: 520,
          borderRadius: 9999,
          background: BRAND.green,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 120,
          right: 120,
          width: 200,
          height: 200,
          borderRadius: 9999,
          background: BRAND.sun,
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: "100%",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 18,
              background: BRAND.green,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {/* Logo sparkle as SVG — a text glyph would make next/og fetch a font over the network. */}
            <svg width="38" height="38" viewBox="0 0 24 24" fill={BRAND.sun}>
              <path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z" />
              <circle cx="19" cy="19" r="2.2" />
            </svg>
          </div>
          <div style={{ fontSize: 40, fontWeight: 700 }}>Brightnest</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 820 }}>
          <div
            style={{
              fontSize: 26,
              letterSpacing: 3,
              textTransform: "uppercase",
              color: BRAND.sun,
              fontWeight: 700,
            }}
          >
            {eyebrow}
          </div>
          <div style={{ fontSize: 64, lineHeight: 1.05, fontWeight: 800 }}>{title}</div>
        </div>
      </div>
    </div>,
    OG_SIZE,
  );
}
