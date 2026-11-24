import { BRAND } from "@/lib/brand";

/**
 * Web app manifest for the cleaner app (served outside /staff so it loads without a session).
 * Scope /staff: installing from any staff page opens Today in standalone mode.
 */
export const dynamic = "force-static";

export function GET() {
  const manifest = {
    id: "/staff",
    name: "Brightnest Staff",
    short_name: "Brightnest",
    description: "Today's visits, checklists, photos, hours and pay.",
    start_url: "/staff",
    scope: "/staff",
    display: "standalone",
    orientation: "portrait",
    background_color: BRAND.ground,
    theme_color: BRAND.green,
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/staff/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/staff/512", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/staff/512-maskable",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "Schedule", url: "/staff/schedule" },
      { name: "Time & pay", url: "/staff/pay" },
      { name: "Messages", url: "/staff/messages" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
